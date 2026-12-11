#!/usr/bin/env bash
# SPLARO backup drill, weekly — proves the off-site copy can really be restored.
#
#   1. pg_dump the mirror (Neon) → restore into a scratch DB here (splaro_drill)
#   2. row counts of every table: scratch DB == mirror
#   3. newest daily snapshot (db + kit) in splaro_ops.snapshots: download,
#      sha256 matches what was stored; both are age-encrypted (a legacy plain
#      db snapshot must at least be a readable dump)
#   4. drop the scratch DB, report on Telegram
#
# Touches nothing live: the scratch DB is separate and always dropped.
set -euo pipefail
umask 077
OPS_NAME=backup-drill
# shellcheck source=common.sh
. "$(dirname "$(readlink -f "$0")")/common.sh"
ops_lock backup-drill

SCRATCH=splaro_drill
WORK="$(mktemp -d)"
cleanup() { sudo -u postgres "$PG_BIN/dropdb" --if-exists --force "$SCRATCH" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
trap 'alert_fail backup-drill "backup drill crashed at line $LINENO — see /var/log/splaro/backup-drill.log"' ERR

names="$(mirror_names)"
[ -n "$names" ] || { alert_fail backup-drill "no off-site mirror configured — nothing to drill"; exit 1; }
report=(); failed=0

for name in $names; do
  url="$(mirror_url "$name")"
  ops_log "drill $name: dump mirror"
  if ! "$PG_BIN/pg_dump" -Fc --no-owner --no-privileges --schema=public "$url" > "$WORK/mirror.dump" 2> "$WORK/dump.err"; then
    report+=("❌ $name: cannot dump mirror ($(tail -1 "$WORK/dump.err" | cut -c1-150))"); failed=1; continue
  fi
  sudo -u postgres "$PG_BIN/dropdb" --if-exists --force "$SCRATCH" >/dev/null 2>&1 || true
  sudo -u postgres "$PG_BIN/createdb" "$SCRATCH"
  # Fed on stdin, so the dump (customer data) never needs to be readable by postgres.
  # --clean: a schema-only (-n public) dump carries CREATE SCHEMA public, which
  # a fresh database already has.
  if ! sudo -u postgres "$PG_BIN/pg_restore" --clean --if-exists --no-owner --no-privileges --exit-on-error \
      -d "$SCRATCH" < "$WORK/mirror.dump" > "$WORK/restore.err" 2>&1; then
    report+=("❌ $name: restore into scratch DB failed ($(grep -m1 'error' "$WORK/restore.err" | cut -c1-150))"); failed=1; continue
  fi
  a="$(db_row_counts "$url")"; b="$(db_row_counts "$SCRATCH")"
  if [ "$a" != "$b" ]; then
    report+=("❌ $name: restored copy differs from mirror"); failed=1; continue
  fi
  tables="$(printf '%s\n' "$a" | grep -c .)"
  products="$(printf '%s\n' "$a" | awk -F'|' '$1=="Product"{print $2}')"
  orders="$(printf '%s\n' "$a" | awk -F'|' '$1=="Order"{print $2}')"
  report+=("✅ $name: restore OK — $tables tables, products ${products:-0}, orders ${orders:-0}")

  for kind in db kit; do
    row="$(psql_q "$url" "select id||'|'||sha256||'|'||to_char(taken_at,'YYYY-MM-DD HH24:MI') from splaro_ops.snapshots where kind='$kind' order by taken_at desc limit 1" 2>/dev/null || true)"
    if [ -z "$row" ]; then report+=("⚠️ $name: no $kind snapshot yet"); [ "$kind" = db ] && failed=1; continue; fi
    IFS='|' read -r sid ssha sat <<<"$row"
    psql_q "$url" "select encode(data,'base64') from splaro_ops.snapshots where id=$sid" | base64 -d > "$WORK/snap.$kind"
    got="$(sha256sum "$WORK/snap.$kind" | cut -d' ' -f1)"
    if [ "$got" != "$ssha" ]; then report+=("❌ $name: $kind snapshot $sat checksum mismatch"); failed=1; continue; fi
    # db snapshots are age-encrypted to the owner's key since 2026-12-11, so this
    # server can only prove they are intact (checksum above) and encrypted; the
    # restore itself is proven by the mirror drill above. Older plain ones must
    # still read as a dump.
    if [ "$kind" = db ] && ! head -c 21 "$WORK/snap.db" | grep -q 'age-encryption.org/v1' \
        && ! "$PG_BIN/pg_restore" --list "$WORK/snap.db" >/dev/null 2>&1; then
      report+=("❌ $name: db snapshot $sat is neither encrypted nor a readable dump"); failed=1; continue
    fi
    if [ "$kind" = kit ] && ! head -c 21 "$WORK/snap.kit" | grep -q 'age-encryption.org/v1'; then
      report+=("❌ $name: kit snapshot $sat is not age-encrypted"); failed=1; continue
    fi
    report+=("✅ $name: $kind snapshot $sat intact")
  done
done

msg="$(printf '%s\n' "${report[@]}")"
ops_log "$msg"
printf '{"at":"%s","ok":%s}\n' "$(date -Is)" "$([ $failed = 0 ] && echo true || echo false)" > "$SPLARO_STATE_DIR/drill-status.json"
if [ "$failed" = 0 ]; then
  tg_send "🧪 SPLARO weekly backup drill passed ($(hostname))
$msg"
  alert_ok backup-drill
else
  alert_fail backup-drill "weekly backup drill FAILED
$msg"
  exit 1
fi
