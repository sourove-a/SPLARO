#!/usr/bin/env bash
# SPLARO — connect the off-site database mirror (run on the owner's Mac).
#
#   pnpm vps:mirror                  Neon (recommended)
#   pnpm vps:mirror -- --supabase    optional second mirror
#
# Asks for the connection string with hidden input, so it never lands in a chat,
# a terminal scrollback or shell history. Then:
#   1. checks it from the VPS (reachable, Postgres 16, can write)
#   2. stores it on the VPS in /root/.splaro-mirrors (root only, 600)
#   3. stores it on this Mac in ~/.splaro/recovery.env (600) — the rescue path
#      when the VPS itself is gone
#   4. runs the first backup → mirror → row-count verification right away
set -euo pipefail

KEY="${SPLARO_SSH_KEY:-$HOME/.ssh/splaro_vps}"
DOMAIN="${SPLARO_DOMAIN:-splaro.co}"
HOST="${VPS_HOST:-$(dig +short "$DOMAIN" A @1.1.1.1 | tail -1)}"
RECOVERY_ENV="${SPLARO_RECOVERY_ENV:-$HOME/.splaro/recovery.env}"
NAME=NEON_MIRROR_URL LABEL=Neon
[ "${1:-}" = "--supabase" ] && NAME=SUPABASE_MIRROR_URL LABEL=Supabase
[ "${1:-}" = "--" ] && [ "${2:-}" = "--supabase" ] && NAME=SUPABASE_MIRROR_URL LABEL=Supabase

die() { echo "ERROR: $*" >&2; exit 1; }
on() { ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15 "root@$HOST" "$@"; }
[ -f "$KEY" ] || die "missing SSH key $KEY"
on true </dev/null 2>/dev/null || die "cannot SSH to root@$HOST"

echo "VPS: $HOST"
echo "Paste the $LABEL connection string (direct, not pooled). Input is hidden."
read -r -s -p "> " URL || die "no connection string given"; echo
URL="$(printf '%s' "$URL" | tr -d '[:space:]')"
[[ "$URL" =~ ^postgres(ql)?://[^@]+@[^/]+/[^?]+ ]] || die "that does not look like postgresql://user:pass@host/db"
# Neon's pooled host (…-pooler.…) runs PgBouncer in transaction mode, which
# breaks pg_restore --single-transaction. The direct host is the same name
# without "-pooler".
if [[ "$URL" == *-pooler.* ]]; then URL="${URL/-pooler./.}"; echo "· switched to the direct (non-pooled) host"; fi
[[ "$URL" == *sslmode=* ]] || { [[ "$URL" == *\?* ]] && URL="$URL&sslmode=require" || URL="$URL?sslmode=require"; }

# The URL travels over SSH stdin only — never in a command line (ps) or a log.
printf '%s\n' "$URL" | on 'umask 077; cat > /root/.splaro-mirror.candidate'
on "bash -s" <<EOS
set -euo pipefail
NAME=$NAME
MURL=\$(cat /root/.splaro-mirror.candidate)
trap 'rm -f /root/.splaro-mirror.candidate' EXIT
PG=/usr/lib/postgresql/16/bin
v=\$(\$PG/psql "\$MURL" -XAt -v ON_ERROR_STOP=1 -c 'show server_version_num' 2>&1) || { echo "✘ cannot connect: \$(echo "\$v" | tail -1 | cut -c1-160)"; exit 1; }
[ "\${v:0:2}" = 16 ] || { echo "✘ mirror runs Postgres \${v:0:2}, needs 16 (create the Neon project with Postgres 16)"; exit 1; }
\$PG/psql "\$MURL" -XAt -v ON_ERROR_STOP=1 -c 'create table if not exists public._splaro_write_probe(x int); drop table public._splaro_write_probe' >/dev/null \
  || { echo "✘ connected, but this role cannot create tables"; exit 1; }
echo "✔ reachable from the VPS, Postgres \${v:0:2}, writable"
umask 077
{ grep -vE "^\$NAME=" /root/.splaro-mirrors 2>/dev/null || true; echo "\$NAME=\$MURL"; } > /root/.splaro-mirrors.new
mv /root/.splaro-mirrors.new /root/.splaro-mirrors
echo "✔ saved on the VPS (/root/.splaro-mirrors, root only)"
EOS

mkdir -p "$(dirname "$RECOVERY_ENV")"; chmod 700 "$(dirname "$RECOVERY_ENV")"
( umask 077
  { grep -vE "^$NAME=" "$RECOVERY_ENV" 2>/dev/null || true; echo "$NAME=$URL"; } > "$RECOVERY_ENV.new"
  mv "$RECOVERY_ENV.new" "$RECOVERY_ENV" )
echo "✔ saved on this Mac ($RECOVERY_ENV) — used by pnpm vps:move when the VPS is gone"
unset URL

BACKUP=/opt/splaro/ops/db-backup.sh
if ! on "test -x $BACKUP" </dev/null; then
  echo "· backup jobs are not on the VPS yet — they install with the next deploy,"
  echo "  and the first backup to $LABEL runs within the hour after that."
  exit 0
fi
echo "· first backup → $LABEL (takes ~1 min)…"
# The owner connecting a mirror from the live server makes that server its writer.
st="$(on "SPLARO_MIRROR_TAKEOVER=1 bash $BACKUP >/dev/null 2>&1; cat /var/lib/splaro/backup-status.json 2>/dev/null" </dev/null || true)"
[ -n "$st" ] || die "backup did not run — see /var/log/splaro/db-backup.log on the VPS"
python3 -c '
import json, sys
s = json.loads(sys.argv[1])
for n, m in s["mirrors"].items():
    print(("✔" if m["state"] == "ok" else "✘"), n, m["state"], m["at"])
print("  products %s, orders %s, customers %s — %s tables, %s rows" % (s["products"], s["orders"], s["customers"], s["tables"], s["rows"]))
sys.exit(1 if s["problems"] else 0)' "$st"
echo "Done. Check everything any time with: pnpm vps:check"
