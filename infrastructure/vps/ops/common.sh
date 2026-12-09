# shellcheck shell=bash
# SPLARO server ops — shared helpers, sourced by the scripts in this folder.
# Installed to /opt/splaro/ops/ by infrastructure/vps/install-ops.sh.
#
# Nothing here prints secret values: env_get returns them to the caller only.

export LC_ALL=C   # sort/join must agree on order when comparing row counts
SPLARO_ENV="${SPLARO_ENV:-/var/www/splaro/.env}"
SPLARO_STATE_DIR="${SPLARO_STATE_DIR:-/var/lib/splaro}"
SPLARO_BACKUP_DIR="${SPLARO_BACKUP_DIR:-/var/backups/splaro}"
SPLARO_MIRRORS="${SPLARO_MIRRORS:-/root/.splaro-mirrors}"
SPLARO_DB="${SPLARO_DB:-splaro_db}"
# Same major as the server, so local dumps restore with the matching pg_restore
# and the mirror (Neon, Postgres 16) accepts them without version-only errors.
PG_MAJOR="${PG_MAJOR:-16}"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/${PG_MAJOR}/bin}"

# A server that handed production to a new box (move-vps.sh --cutover writes
# this file) must never back up, mirror or store kits again.
if [ -f /etc/splaro-retired ]; then
  echo "[${OPS_NAME:-ops}] server retired — $(cat /etc/splaro-retired); nothing to do"
  exit 0
fi

# Unique per installed machine, so a reinstalled or cloned box is told apart
# even when it keeps the same hostname.
MACHINE_ID="$(cat /etc/machine-id 2>/dev/null || hostname)"

mkdir -p "$SPLARO_STATE_DIR" /var/log/splaro
chmod 700 "$SPLARO_STATE_DIR"

ops_log() { echo "[${OPS_NAME:-ops} $(date '+%F %T')] $*"; }

# env_get KEY → value from the app .env (quotes stripped). Empty when unset.
env_get() {
  local line
  line="$(grep -E "^$1=" "$SPLARO_ENV" 2>/dev/null | tail -1)" || true
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  line="${line%\'}"; line="${line#\'}"
  printf '%s' "$line"
}

# tg_send TEXT → Telegram message to the admin chat. Never fails the caller.
tg_send() {
  local tok chat
  tok="$(env_get TELEGRAM_BOT_TOKEN)"
  chat="$(env_get TELEGRAM_ADMIN_CHAT_ID)"
  [ -n "$chat" ] || chat="$(env_get TELEGRAM_ADMIN_USER_ID)"
  [ -n "$tok" ] && [ -n "$chat" ] || return 0
  curl -s -m 15 -o /dev/null "https://api.telegram.org/bot${tok}/sendMessage" \
    --data-urlencode "chat_id=${chat}" --data-urlencode "text=$1" || true
}

# Alert once when a job starts failing, again every 6 h while it keeps failing,
# and once more when it recovers — so a broken backup can never go quiet
# (Neon sat on a July snapshot until December because nothing said so).
#   alert_fail JOB "message"   alert_ok JOB "recovered message"
alert_fail() {
  local job="$1" msg="$2" f="$SPLARO_STATE_DIR/alert-$1" now last
  now="$(date +%s)"; last="$(cat "$f" 2>/dev/null || echo 0)"
  if [ $((now - last)) -ge 21600 ]; then
    tg_send "⚠️ SPLARO $(hostname): ${msg}"
    echo "$now" > "$f"
  fi
  ops_log "FAIL $job: $msg"
}
alert_ok() {
  local job="$1" f="$SPLARO_STATE_DIR/alert-$1"
  if [ -f "$f" ]; then
    rm -f "$f"
    [ -n "${2:-}" ] && tg_send "✅ SPLARO $(hostname): $2"
  fi
  return 0
}

# Mirror URLs (NEON_MIRROR_URL, SUPABASE_MIRROR_URL) from /root/.splaro-mirrors.
mirror_names() {
  local n
  [ -f "$SPLARO_MIRRORS" ] || return 0
  for n in NEON_MIRROR_URL SUPABASE_MIRROR_URL; do
    grep -qE "^${n}=.+" "$SPLARO_MIRRORS" && echo "$n"
  done
  return 0
}
mirror_url() {
  local line
  line="$(grep -E "^$1=" "$SPLARO_MIRRORS" 2>/dev/null | tail -1)" || true
  line="${line#*=}"; line="${line%\"}"; line="${line#\"}"; line="${line%\'}"; line="${line#\'}"
  printf '%s' "$line"
}

# One run at a time per job.
ops_lock() {
  exec 9>"/var/lock/splaro-${1}.lock"
  flock -n 9 || { ops_log "another $1 run is active — skipping"; exit 0; }
}

# Row counts per table from a custom-format dump, taken from its COPY blocks:
# "Table|rows" lines, sorted. They describe the dump's own snapshot, so they
# can be compared against a restored copy without racing live writes.
dump_row_counts() {
  "$PG_BIN/pg_restore" -f - --data-only --schema=public "$1" | awk '
    /^COPY / { t=$2; sub(/^public\./, "", t); gsub(/"/, "", t); n=0; inb=1; next }
    inb && /^\\\.$/ { print t "|" n; inb=0; next }
    inb { n++ }' | sort
}

# Row counts per table in a live database (URL or local name), same format.
db_row_counts() {
  local target="$1" sql
  sql="$(psql_q "$target" "select string_agg(format('select %L || ''|'' || count(*) from public.%I', table_name, table_name), ' union all ' order by table_name) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")"
  [ -n "$sql" ] || return 1
  psql_q "$target" "$sql" | sort
}

# psql_q TARGET SQL — TARGET is a postgres:// URL or a local database name.
psql_q() {
  if [[ "$1" == postgres* ]]; then
    "$PG_BIN/psql" "$1" -X -At -v ON_ERROR_STOP=1 -c "$2"
  else
    sudo -u postgres "$PG_BIN/psql" -d "$1" -X -At -v ON_ERROR_STOP=1 -c "$2"
  fi
}

# Store a file in the mirror's splaro_ops.snapshots table (kind: db|kit),
# keeping the newest $3 of that kind. Sent over stdin as base64, so size is
# not limited by argument length.
mirror_store_blob() {
  local url="$1" kind="$2" keep="$3" file="$4" sha bytes
  sha="$(sha256sum "$file" | cut -d' ' -f1)"
  bytes="$(stat -c %s "$file")"
  "$PG_BIN/psql" "$url" -X -q -v ON_ERROR_STOP=1 <<SQL
SET client_min_messages = warning;
CREATE SCHEMA IF NOT EXISTS splaro_ops;
CREATE TABLE IF NOT EXISTS splaro_ops.snapshots (
  id        bigserial PRIMARY KEY,
  kind      text        NOT NULL,
  taken_at  timestamptz NOT NULL DEFAULT now(),
  host      text        NOT NULL,
  name      text        NOT NULL,
  sha256    text        NOT NULL,
  bytes     integer     NOT NULL,
  data      bytea       NOT NULL
);
SQL
  {
    printf "INSERT INTO splaro_ops.snapshots (kind, host, name, sha256, bytes, data) VALUES ('%s', '%s', '%s', '%s', %s, decode('" \
      "$kind" "$(hostname)" "$(basename "$file")" "$sha" "$bytes"
    base64 -w0 "$file"
    printf "', 'base64'));\n"
    printf "DELETE FROM splaro_ops.snapshots WHERE kind = '%s' AND id NOT IN (SELECT id FROM splaro_ops.snapshots WHERE kind = '%s' ORDER BY taken_at DESC LIMIT %s);\n" \
      "$kind" "$kind" "$keep"
  } | "$PG_BIN/psql" "$url" -X -q -v ON_ERROR_STOP=1
}

# ── Mirror ownership ───────────────────────────────────────────
# Exactly one server may write a mirror: the one recorded in
# splaro_ops.primary_host. Without this, the old box during a move — or a
# "dead" VPS that comes back to life after a rescue — would overwrite the
# mirror with its stale database every hour.
# A move hands ownership over explicitly: SPLARO_MIRROR_TAKEOVER=1.

# mirror_owner URL → "machine_id|host" of the current owner, or nothing.
mirror_owner() {
  psql_q "$1" "select machine_id || '|' || host from splaro_ops.primary_host" 2>/dev/null || true
}

# mirror_is_mine URL → 0 when this server may write the mirror.
mirror_is_mine() {
  local owner
  owner="$(mirror_owner "$1")"
  [ -z "$owner" ] || [ "${owner%%|*}" = "$MACHINE_ID" ] || [ "${SPLARO_MIRROR_TAKEOVER:-0}" = 1 ]
}

# mirror_claim URL → record this server as the mirror's owner.
mirror_claim() {
  "$PG_BIN/psql" "$1" -X -q -v ON_ERROR_STOP=1 -v mid="$MACHINE_ID" -v host="$(hostname)" <<'SQL'
SET client_min_messages = warning;
CREATE SCHEMA IF NOT EXISTS splaro_ops;
CREATE TABLE IF NOT EXISTS splaro_ops.primary_host (
  one        boolean     PRIMARY KEY DEFAULT true CHECK (one),
  machine_id text        NOT NULL,
  host       text        NOT NULL,
  since      timestamptz NOT NULL DEFAULT now(),
  seen       timestamptz NOT NULL DEFAULT now()
);
INSERT INTO splaro_ops.primary_host (machine_id, host) VALUES (:'mid', :'host')
ON CONFLICT (one) DO UPDATE SET
  since      = CASE WHEN splaro_ops.primary_host.machine_id = excluded.machine_id
                    THEN splaro_ops.primary_host.since ELSE now() END,
  machine_id = excluded.machine_id,
  host       = excluded.host,
  seen       = now();
SQL
}
