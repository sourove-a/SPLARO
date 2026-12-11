#!/usr/bin/env bash
# SPLARO hourly database backup — local Postgres stays the primary.
#
#   1. pg_dump -Fc of splaro_db → /var/backups/splaro/hourly (48 kept)
#      and the first dump of each day → /var/backups/splaro/daily (30 kept)
#   2. Mirror that dump into every URL in /root/.splaro-mirrors
#      (NEON_MIRROR_URL, SUPABASE_MIRROR_URL) in ONE transaction: the mirror is
#      either the new copy or the previous one, never half of each.
#   3. Verify: row count of every table in the mirror == row count in the dump.
#   4. Once a day, also store the dump itself in the mirror
#      (splaro_ops.snapshots, 30 kept) — off-site history beyond Neon's own
#      restore window, so a deletion that already reached the mirror can still
#      be undone from an older day.
#   5. Status → /var/lib/splaro/backup-status.json; Telegram on failure,
#      on recovery, and one "backup OK" summary per day.
#
# Every dump kept on disk (and the daily snapshot sent to the mirror) is
# encrypted with age to the owner's SSH key(s) in /opt/splaro/ops/recipients.txt,
# like the server kit. Only that private key on the owner's Mac opens it, so
# root on this server cannot read old backups. The plain dump lives only for
# the few seconds the checks and the mirror restore need it.
#   decrypt:  age -d -i ~/.ssh/splaro_vps splaro_db-….dump.age > db.dump
#
# Never reads from a mirror back into the local database.
set -euo pipefail
umask 077
OPS_NAME=db-backup
# shellcheck source=common.sh
. "$(dirname "$(readlink -f "$0")")/common.sh"
ops_lock db-backup

HOURLY="$SPLARO_BACKUP_DIR/hourly"
DAILY="$SPLARO_BACKUP_DIR/daily"
mkdir -p "$HOURLY" "$DAILY"
STAMP="$(date +%F-%H%M)"
FILE="$HOURLY/splaro_db-$STAMP.dump"
STATUS="$SPLARO_STATE_DIR/backup-status.json"
RECIPIENTS="${SPLARO_KIT_RECIPIENTS:-/opt/splaro/ops/recipients.txt}"
ENC="$FILE.age"
problems=()

# encrypt_dump PLAIN OUT → age-encrypt to the owner's key; succeeds only if OUT
# is a real age file. The caller removes PLAIN once this has succeeded.
encrypt_dump() {
  age -R "$RECIPIENTS" -o "$2.part" "$1" \
    && head -c 21 "$2.part" | grep -q 'age-encryption.org/v1' \
    && mv "$2.part" "$2"
}
# The plain copy never outlives this run once the encrypted one exists.
trap '[ -s "$ENC" ] && rm -f "$FILE"; rm -f "$FILE.part" "$ENC.part"' EXIT

trap 'alert_fail db-backup "database backup crashed at line $LINENO — see /var/log/splaro/db-backup.log"' ERR

# ── 1. local dump ──────────────────────────────────────────────
ops_log "dump → $FILE"
sudo -u postgres "$PG_BIN/pg_dump" -Fc --no-owner --no-privileges "$SPLARO_DB" > "$FILE.part"
mv "$FILE.part" "$FILE"
"$PG_BIN/pg_restore" --list "$FILE" > /dev/null
DUMP_SHA="$(sha256sum "$FILE" | cut -d' ' -f1)"
DUMP_BYTES="$(stat -c %s "$FILE")"
COUNTS="$(dump_row_counts "$FILE")"
TABLES="$(printf '%s\n' "$COUNTS" | grep -c . || true)"
ROWS="$(printf '%s\n' "$COUNTS" | awk -F'|' '{s+=$2} END {print s+0}')"
count_of() { printf '%s\n' "$COUNTS" | awk -F'|' -v t="$1" '$1==t {print $2}'; }
ops_log "ok $(du -h "$FILE" | cut -f1) — $TABLES tables, $ROWS rows"
[ "$TABLES" -gt 0 ] || problems+=("local dump has no tables")

# ── 1b. encrypt to the owner's key ─────────────────────────────
# Without age or recipients the backup is still kept (plain) and we alert:
# a readable backup beats no backup.
KEEP="$FILE"
if command -v age >/dev/null && [ -s "$RECIPIENTS" ] && encrypt_dump "$FILE" "$ENC"; then
  KEEP="$ENC"
  ops_log "encrypted → $(basename "$ENC")"
  # One-time move to encrypted storage: older plain dumps (and any left by a
  # run that could not encrypt) are converted, never just deleted.
  while IFS= read -r old; do
    if encrypt_dump "$old" "$old.age"; then
      touch -r "$old" "$old.age"; rm -f "$old"; ops_log "converted $(basename "$old") → .age"
    else
      problems+=("could not encrypt older dump $(basename "$old")")
    fi
  done < <(find "$SPLARO_BACKUP_DIR" -path "$SPLARO_BACKUP_DIR/kit" -prune -o -type f -name '*.dump' ! -path "$FILE" -print)
else
  problems+=("dump NOT encrypted (age or $RECIPIENTS missing) — backup kept readable on this server")
fi

TODAY="$(date +%F)"
DAILY_NEW=0
if ! ls "$DAILY"/splaro_db-"$TODAY"-*.dump* >/dev/null 2>&1; then
  cp -a "$KEEP" "$DAILY/"
  DAILY_NEW=1
fi
find "$HOURLY" -name 'splaro_db-*.dump*' -mmin +$((48 * 60)) -delete
find "$DAILY" -name 'splaro_db-*.dump*' -mtime +30 -delete
# Dumps from the previous single-folder layout (pg_dump 18 format) age out here.
find "$SPLARO_BACKUP_DIR" -maxdepth 1 -name 'splaro_db-*.dump*' -mtime +14 -delete

# ── 2–4. mirrors ───────────────────────────────────────────────
mirror_json=""
LOCAL_MAJOR="$(psql_q "$SPLARO_DB" 'show server_version_num' | cut -c1-2)"
for name in $(mirror_names); do
  url="$(mirror_url "$name")"
  state="ok"; detail=""
  if ! remote_ver="$(psql_q "$url" 'show server_version_num' 2>/dev/null)"; then
    state="unreachable"; detail="cannot connect"
  elif [ "${remote_ver:0:2}" != "$LOCAL_MAJOR" ]; then
    state="version"; detail="mirror is Postgres ${remote_ver:0:2}, server is $LOCAL_MAJOR — create the mirror with Postgres $LOCAL_MAJOR"
  elif ! mirror_is_mine "$url"; then
    state="not-primary"
    detail="mirror belongs to $(mirror_owner "$url" | cut -d'|' -f2) — not overwriting it from $(hostname). Only after a real move, on the new server: SPLARO_MIRROR_TAKEOVER=1 /opt/splaro/ops/db-backup.sh"
  else
    ops_log "mirror → $name (single transaction)"
    if ! "$PG_BIN/pg_restore" --clean --if-exists --no-owner --no-privileges --schema=public \
        --single-transaction -d "$url" "$FILE" > "/var/log/splaro/mirror-$name.log" 2>&1; then
      state="restore-failed"; detail="$(tail -3 "/var/log/splaro/mirror-$name.log" | tr '\n' ' ' | cut -c1-300)"
    else
      remote_counts="$(db_row_counts "$url" 2>/dev/null || true)"
      # Compare only the tables this dump has; extra tables in the mirror are ignored.
      diffs="$(join -t'|' -a1 -e MISSING -o 0,1.2,2.2 <(printf '%s\n' "$COUNTS") <(printf '%s\n' "$remote_counts") \
        | awk -F'|' '$2 != $3 {print $1 " local=" $2 " mirror=" $3}' | head -5)"
      if [ -n "$diffs" ]; then
        state="mismatch"; detail="$(printf '%s' "$diffs" | tr '\n' ';')"
      fi
    fi
  fi
  if [ "$state" = "ok" ] && ! mirror_claim "$url"; then
    state="claim-failed"; detail="could not record this server as the mirror's owner"
  fi
  if [ "$state" = "ok" ]; then
    ops_log "$name verified — $TABLES tables, $ROWS rows match"
    if [ "$DAILY_NEW" = "1" ] || ! psql_q "$url" "select 1 from splaro_ops.snapshots where kind='db' and taken_at::date = current_date limit 1" 2>/dev/null | grep -q 1; then
      if mirror_store_blob "$url" db 30 "$KEEP"; then
        ops_log "$name daily snapshot stored"
      else
        state="snapshot-failed"; detail="could not store daily dump in splaro_ops.snapshots"
      fi
    fi
  fi
  [ "$state" = "ok" ] || problems+=("$name: $state — $detail")
  mirror_json="${mirror_json}${mirror_json:+,}\"$name\":{\"state\":\"$state\",\"at\":\"$(date -Is)\"}"
done
[ -n "$(mirror_names)" ] || problems+=("no off-site mirror configured (/root/.splaro-mirrors) — backups exist on this server only")

# ── 5. status + alerts ─────────────────────────────────────────
N_PRODUCTS="$(count_of Product)"; N_ORDERS="$(count_of Order)"; N_CUSTOMERS="$(count_of Customer)"
cat > "$STATUS.tmp" <<JSON
{"at":"$(date -Is)","file":"$(basename "$KEEP")","encrypted":$([ "$KEEP" = "$ENC" ] && echo true || echo false),"bytes":$DUMP_BYTES,"sha256":"$DUMP_SHA","tables":$TABLES,"rows":$ROWS,"products":${N_PRODUCTS:-0},"orders":${N_ORDERS:-0},"customers":${N_CUSTOMERS:-0},"mirrors":{${mirror_json}},"problems":${#problems[@]}}
JSON
mv "$STATUS.tmp" "$STATUS"

# Keep the encrypted server kit current (no-op unless a kit file changed or the
# newest kit is a day old). Runs before the problem exit below: a mirror that
# is down must not also stop the local kit. It raises its own alerts.
"$(dirname "$(readlink -f "$0")")/server-kit.sh" || true

if [ "${#problems[@]}" -gt 0 ]; then
  alert_fail db-backup "backup problem — $(printf '%s; ' "${problems[@]}")"
  exit 1
fi
alert_ok db-backup "database backup recovered — mirror verified again"

# One summary a day, after 10:00 Bangladesh time, so silence itself means trouble.
HB="$SPLARO_STATE_DIR/backup-heartbeat"
if [ "$(TZ=Asia/Dhaka date +%H)" -ge 10 ] && [ "$(cat "$HB" 2>/dev/null)" != "$(TZ=Asia/Dhaka date +%F)" ]; then
  tg_send "✅ SPLARO backup OK ($(hostname))
products ${N_PRODUCTS:-0} · orders ${N_ORDERS:-0} · customers ${N_CUSTOMERS:-0}
off-site: $(mirror_names | tr '\n' ' ')verified $(date '+%H:%M')
local: 48 hourly + 30 daily dumps, encrypted to the owner's key"
  TZ=Asia/Dhaka date +%F > "$HB"
fi

ops_log "done"
