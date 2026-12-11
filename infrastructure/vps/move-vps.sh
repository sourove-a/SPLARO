#!/usr/bin/env bash
# SPLARO — move production to a new VPS with one command (run on the owner's Mac).
#
#   pnpm vps:check                                 readiness report, changes nothing
#   pnpm vps:move -- --to NEW_IP                   build the new box (old one keeps serving)
#   pnpm vps:move -- --to NEW_IP --cutover         final data sync, old box forwards to new
#   pnpm vps:move -- --to NEW_IP --finish          after DNS points to NEW_IP
#
# Sources, in order of preference:
#   live    old VPS reachable over SSH → fresh dump, uploads, .env, certs from it
#   rescue  old VPS dead → Neon mirror (DB), R2 (uploads), encrypted server kit
#           in Neon (secrets + certs; opened on this Mac with ~/.ssh/splaro_vps)
#
# Options:  --from OLD_IP   (default: current DNS A record of splaro.co)
#           --rescue        force rescue mode even if the old box answers
#           --snapshot DAY  rescue: restore the daily snapshot of DAY (YYYY-MM-DD)
#                           instead of the latest hourly mirror
#           --yes           do not ask before each irreversible step
#
# Needs: ssh key ~/.ssh/splaro_vps on the new box (Contabo: add it when ordering,
# or paste infrastructure/vps/authorized-keys/splaro-mac.pub into
# /root/.ssh/authorized_keys from the web console), gh (logged in), psql, and
# for rescue: age (brew install age) + ~/.splaro/recovery.env (NEON_MIRROR_URL).
# Secrets never print and never touch this Mac's disk — they stream over SSH.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
KEY="${SPLARO_SSH_KEY:-$HOME/.ssh/splaro_vps}"
REPO="${GITHUB_REPOSITORY:-sourove-a/SPLARO}"
REPO_URL="https://github.com/${REPO}.git"
DOMAIN="${SPLARO_DOMAIN:-splaro.co}"
HOSTS=("$DOMAIN" "www.$DOMAIN" "admin.$DOMAIN" "api.$DOMAIN")
RECOVERY_ENV="${SPLARO_RECOVERY_ENV:-$HOME/.splaro/recovery.env}"
KIT_PATHS="/var/www/splaro/.env /root/.splaro-mirrors /etc/letsencrypt /etc/nginx/sites-available/splaro.co.conf /etc/nginx/snippets /etc/ssh/sshd_config.d/00-splaro-hardening.conf /etc/fail2ban/jail.local /etc/fail2ban/jail.d"

MODE=move NEW="" OLD="" FORCE_RESCUE=0 SNAPSHOT="" YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE=check ;;
    --to) NEW="$2"; shift ;;
    --from) OLD="$2"; shift ;;
    --cutover) MODE=cutover ;;
    --finish) MODE=finish ;;
    --rescue) FORCE_RESCUE=1 ;;
    --snapshot) SNAPSHOT="$2"; shift ;;
    --yes) YES=1 ;;
    -h|--help) sed -n 2,26p "$0"; exit 0 ;;
    --) ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

c_ok=$'\e[32m'; c_bad=$'\e[31m'; c_dim=$'\e[2m'; c_end=$'\e[0m'
step() { echo; echo "━━ $*"; }
ok()   { echo "  ${c_ok}✔${c_end} $*"; }
bad()  { echo "  ${c_bad}✘${c_end} $*"; FAILS=$((FAILS + 1)); }
info() { echo "  ${c_dim}$*${c_end}"; }
die()  { echo "${c_bad}ERROR:${c_end} $*" >&2; exit 1; }
FAILS=0
confirm() {
  [ "$YES" = 1 ] && return 0
  read -r -p "  → $* [y/N] " a; [ "$a" = y ] || [ "$a" = Y ] || die "stopped"
}
SSH_OPTS=(-i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=20)
on()   { local h="$1"; shift; ssh "${SSH_OPTS[@]}" "root@$h" "$@"; }
alive(){ [ -n "$1" ] && ssh "${SSH_OPTS[@]}" -o ConnectTimeout=8 "root@$1" true 2>/dev/null; }
dns_a(){ dig +short "$1" A @1.1.1.1 2>/dev/null | tail -1 || true; }
neon_url() { { grep -E '^NEON_MIRROR_URL=' "$RECOVERY_ENV" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | tr -d "\"'"; }

[ -f "$KEY" ] || die "missing SSH key $KEY"
OLD="${OLD:-$(dns_a "$DOMAIN")}"

# Remote helper library, sent ahead of every remote script.
read -r -d '' RLIB <<'LIB' || true
set -euo pipefail
export LC_ALL=C
PG=/usr/lib/postgresql/16/bin
envget() { local l; l="$(grep -E "^$1=" /var/www/splaro/.env 2>/dev/null | tail -1)" || true; l="${l#*=}"; l="${l%\"}"; l="${l#\"}"; printf '%s' "$l"; }
dbparts() { python3 - "$(envget DATABASE_URL)" <<'PY'
import sys, shlex, urllib.parse as u
p = u.urlparse(sys.argv[1])
print("DB_USER=%s DB_PASS=%s DB_NAME=%s" % tuple(shlex.quote(x) for x in (u.unquote(p.username or ""), u.unquote(p.password or ""), p.path.lstrip("/"))))
PY
}
dump_counts() { $PG/pg_restore -f - --data-only --schema=public "$1" | awk '/^COPY /{t=$2;sub(/^public\./,"",t);gsub(/"/,"",t);n=0;b=1;next} b&&/^\\\.$/{print t"|"n;b=0;next} b{n++}' | sort; }
db_counts() { local sql; sql="$(sudo -u postgres $PG/psql -d "$1" -XAt -c "select string_agg(format('select %L || ''|'' || count(*) from public.%I', table_name, table_name), ' union all ' order by table_name) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")"; sudo -u postgres $PG/psql -d "$1" -XAt -c "$sql" | sort; }
LIB

# ════════════════════════════════════════════════════════════════
# CHECK — is everything in place to survive losing the current VPS?
# ════════════════════════════════════════════════════════════════
if [ "$MODE" = check ]; then
  step "Live VPS $OLD"
  alive "$OLD" && ok "SSH works" || { bad "cannot SSH to $OLD"; exit 1; }
  for h in "${HOSTS[@]}"; do [ "$(dns_a "$h")" = "$OLD" ] && ok "DNS $h → $OLD" || bad "DNS $h → $(dns_a "$h") (expected $OLD)"; done

  step "Off-site database copy (Neon) — checked from the VPS"
  json="$(on "$OLD" 'cat /var/lib/splaro/backup-status.json 2>/dev/null' | head -1 || true)"
  # Age computed on the VPS itself; -1 when unknown. A negative or missing age
  # must never pass as "recent".
  age_s="$(on "$OLD" 'f=/var/lib/splaro/backup-status.json; [ -f "$f" ] && echo $(( $(date +%s) - $(stat -c %Y "$f") )) || echo -1' || echo -1)"
  [[ "$age_s" =~ ^-?[0-9]+$ ]] || age_s=-1
  if [ -z "$json" ]; then bad "no backup has run yet (/var/lib/splaro/backup-status.json)"; else
    age_min=$(( age_s / 60 ))
    if [ "$age_s" -ge 0 ] && [ "$age_min" -le 75 ]; then ok "last backup ${age_min} min ago"
    else bad "last backup age unknown or ${age_min} min ago (should be hourly)"; fi
    python3 - "$json" <<'PY' || FAILS=$((FAILS + 1))
import json, sys
OK, BAD = "  \033[32m✔\033[0m", "  \033[31m✘\033[0m"
s = json.loads(sys.argv[1]); bad = 0
print("  · local dump: %s tables, %s rows — products %s, orders %s, customers %s"
      % (s["tables"], s["rows"], s["products"], s["orders"], s["customers"]))
if not s["mirrors"]:
    print(BAD, "no off-site mirror configured"); bad = 1
for n, m in s["mirrors"].items():
    good = m["state"] == "ok"; bad |= not good
    print(OK if good else BAD, "%s: %s (%s)" % (n, m["state"], m["at"]))
sys.exit(1 if bad or s["problems"] else 0)
PY
  fi

  step "Uploads in R2"
  u="$(on "$OLD" 'cat /var/lib/splaro/uploads-status.json 2>/dev/null' || true)"
  if [ -z "$u" ]; then bad "uploads sync has not run yet"; else
    python3 - "$u" <<'PY' || FAILS=$((FAILS + 1))
import json, sys
OK, BAD = "  \033[32m✔\033[0m", "  \033[31m✘\033[0m"
from datetime import datetime, timezone
s = json.loads(sys.argv[1])
age_h = (datetime.now(timezone.utc) - datetime.fromisoformat(s["at"])).total_seconds() / 3600
good = s["missing_in_r2"] == 0 and age_h < 2.5
note = s.get("error") or ("%s missing in R2" % s["missing_in_r2"])
print(OK if good else BAD, "%s local files, %s, %.1f h ago" % (s["local_files"], note, age_h))
sys.exit(0 if good else 1)
PY
  fi

  step "Encrypted server kit (.env, TLS certs, nginx) — opened here with $(basename "$KEY")"
  if ! command -v age >/dev/null; then bad "age not installed on this Mac — brew install age"
  else
    newest="$(on "$OLD" 'ls -t /var/backups/splaro/kit/server-kit-*.tar.gz.age 2>/dev/null | head -1' || true)"
    if [ -z "$newest" ]; then bad "no server kit built yet"; else
      list="$(on "$OLD" "cat '$newest'" | age -d -i "$KEY" 2>/dev/null | tar -tzf - 2>/dev/null || true)"
      if grep -q 'var/www/splaro/.env' <<<"$list" && grep -q 'etc/letsencrypt/live' <<<"$list"; then
        ok "$(basename "$newest") decrypts with your key — .env + certs inside ($(grep -c . <<<"$list") entries)"
      else bad "$(basename "$newest") did not decrypt or is incomplete"; fi
    fi
  fi

  step "Rescue path from this Mac (works even if the VPS is gone)"
  NURL="$(neon_url)"
  if [ -z "$NURL" ]; then bad "no NEON_MIRROR_URL in $RECOVERY_ENV"
  else
    n="$(psql "$NURL" -XAt -c 'select count(*) from "Product"' 2>/dev/null || true)"
    [ -n "$n" ] && ok "Neon reachable from this Mac — $n products" || bad "cannot query Neon from this Mac"
    k="$(psql "$NURL" -XAt -c "select kind||' '||to_char(max(taken_at),'YYYY-MM-DD HH24:MI') from splaro_ops.snapshots group by kind order by kind" 2>/dev/null | tr '\n' ' ' || true)"
    [ -n "$k" ] && ok "snapshots in Neon: $k" || bad "no snapshots in Neon yet"
  fi
  dr="$(on "$OLD" 'cat /var/lib/splaro/drill-status.json 2>/dev/null' || true)"
  [ -n "$dr" ] && { grep -q '"ok":true' <<<"$dr" && ok "last weekly drill passed ($dr)" || bad "last weekly drill failed ($dr)"; } || info "weekly drill has not run yet (Sundays 04:30)"

  step "Auto-deploy"
  # Judge the newest *finished* run; a deploy running right now is not a failure.
  running="$(gh run list --repo "$REPO" --workflow deploy-vps.yml -L 1 --json status,headSha -q '.[0] | select(.status != "completed") | .headSha[0:8]' 2>/dev/null || true)"
  [ -n "$running" ] && info "Deploy VPS running now for $running"
  last="$(gh run list --repo "$REPO" --workflow deploy-vps.yml -L 10 --json status,conclusion,headSha,createdAt -q '[.[] | select(.status == "completed")][0] | "\(.conclusion) \(.headSha[0:8]) \(.createdAt)"' 2>/dev/null || true)"
  [[ "$last" == success* ]] && ok "last finished Deploy VPS run: $last" || bad "last finished Deploy VPS run: ${last:-none}"
  ping="$(on "$OLD" 'ssh -i /root/.ssh/github_actions -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new root@127.0.0.1 SPLARO_GATE_PING 2>&1' || true)"
  [[ "$ping" == "gate ok"* ]] && ok "GitHub Actions key works and is limited to deploys" || bad "deploy gate: $ping"

  echo
  [ "$FAILS" = 0 ] && echo "${c_ok}READY — losing this VPS would not lose data, secrets or uploads.${c_end}" \
                   || { echo "${c_bad}$FAILS problem(s) above — fix before relying on a move.${c_end}"; exit 1; }
  exit 0
fi

# ════════════════════════════════════════════════════════════════
[ -n "$NEW" ] || die "--to NEW_IP is required"
[ "$NEW" != "$OLD" ] || die "--to is the current live server ($OLD)"
command -v gh >/dev/null && gh auth status >/dev/null 2>&1 || die "gh is not logged in (gh auth login)"

SOURCE=rescue
if [ "$FORCE_RESCUE" = 0 ] && alive "$OLD"; then SOURCE=live; fi
if [ "$SOURCE" = rescue ] && [ "$FORCE_RESCUE" = 0 ] && [ "$MODE" != finish ]; then
  # SSH failing is not proof the box is dead (a fail2ban ban of this Mac's IP
  # looks the same). If it still serves the shop, rescuing from Neon would fork
  # production — refuse unless forced.
  hc="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 --resolve "api.$DOMAIN:443:$OLD" "https://api.$DOMAIN/api/v1/health" || true)"
  [ "$hc" = 200 ] && die "old box $OLD refuses SSH but still serves the shop (health 200) — fix SSH (fail2ban ban? try the Contabo console), or pass --rescue if you are sure"
fi

# ════════════════════════════════════════════════════════════════
# FINISH — DNS already points at NEW
# ════════════════════════════════════════════════════════════════
if [ "$MODE" = finish ]; then
  step "DNS"
  for h in "${HOSTS[@]}"; do [ "$(dns_a "$h")" = "$NEW" ] && ok "$h → $NEW" || bad "$h → $(dns_a "$h") — update the A record to $NEW"; done
  [ "$FAILS" = 0 ] || die "switch DNS first, then re-run --finish"
  step "Public HTTPS"
  for u in "https://$DOMAIN/" "https://admin.$DOMAIN/login" "https://api.$DOMAIN/api/v1/health"; do
    c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$u" || true)"; [ "$c" = 200 ] && ok "$u $c" || bad "$u $c"
  done
  step "GitHub auto-deploy → $NEW"
  VPS_HOST="$NEW" bash "$ROOT/infrastructure/vps/sync-github-from-mac.sh"
  step "Certificates renew on the new box"
  on "$NEW" 'certbot renew --dry-run -q && echo renew-ok' | grep -q renew-ok && ok "certbot renew --dry-run" || bad "certbot renew --dry-run failed"
  step "First backup on the new box"
  on "$NEW" 'SPLARO_MIRROR_TAKEOVER=1 /opt/splaro/ops/db-backup.sh >/dev/null 2>&1; cat /var/lib/splaro/backup-status.json' | python3 -c 'import json,sys; s=json.load(sys.stdin); print("  ✔ backup:", s["products"], "products,", "mirrors", {k: v["state"] for k, v in s["mirrors"].items()}) if not s["problems"] else (print("  ✘ backup problems:", s), sys.exit(1))' || FAILS=$((FAILS + 1))
  if alive "$OLD"; then
    step "Old box $OLD"
    info "It forwards traffic to $NEW until you cancel it at Contabo. Its apps and cron jobs are already stopped."
  fi
  on "$NEW" "bash -s" <<'EOS' || true
. /opt/splaro/ops/common.sh; tg_send "✅ SPLARO now runs on $(hostname) ($(hostname -I | awk '{print $1}')). Move finished."
EOS
  echo; [ "$FAILS" = 0 ] && echo "${c_ok}Move finished.${c_end}" || { echo "${c_bad}$FAILS problem(s) above.${c_end}"; exit 1; }
  exit 0
fi

# ════════════════════════════════════════════════════════════════
# MOVE / CUTOVER
# ════════════════════════════════════════════════════════════════
step "Plan"
info "new box: $NEW   old box: $OLD   source: $SOURCE   mode: $MODE"
alive "$NEW" || die "cannot SSH to root@$NEW with $KEY — add $(basename "$KEY").pub to the new box first (see header)"
on "$NEW" '. /etc/os-release; echo "$PRETTY_NAME"' | sed 's/^/  new box OS: /'
if [ "$SOURCE" = rescue ]; then
  command -v age >/dev/null || die "rescue needs age on this Mac: brew install age"
  NURL="$(neon_url)"; [ -n "$NURL" ] || die "rescue needs NEON_MIRROR_URL in $RECOVERY_ENV"
  [ "$MODE" = cutover ] && die "--cutover needs the old box alive; in rescue mode just switch DNS, then --finish"
  info "old box unreachable — restoring from Neon + R2 + encrypted kit"
fi

if [ "$MODE" = move ]; then
  if on "$NEW" 'test -f /var/www/splaro/.env'; then
    confirm "$NEW already has /var/www/splaro/.env — set it up again from scratch?"
  fi

  step "1/7 Code"
  on "$NEW" "command -v git >/dev/null || apt-get -o DPkg::Lock::Timeout=300 install -y -q git >/dev/null; \
    if [ -d /var/www/splaro/.git ]; then git -C /var/www/splaro fetch -q origin main && git -C /var/www/splaro reset -q --hard origin/main; \
    else mkdir -p /var/www && git clone -q --branch main $REPO_URL /var/www/splaro; fi; git -C /var/www/splaro log --oneline -1"

  step "2/7 Secrets, TLS certificates, nginx (server kit)"
  if [ "$SOURCE" = live ]; then
    on "$OLD" "tar -czf - \$(for p in $KIT_PATHS; do [ -e \$p ] && echo \$p; done) 2>/dev/null" \
      | on "$NEW" 'tar -xzf - -C / && chmod 600 /var/www/splaro/.env'
  else
    psql "$NURL" -XAt -c "select encode(data,'base64') from splaro_ops.snapshots where kind='kit' order by taken_at desc limit 1" \
      | base64 -d | age -d -i "$KEY" \
      | on "$NEW" 'tar -xzf - -C / --exclude=etc/cron.d/splaro-ops --exclude=KIT-INFO.txt --exclude=root-crontab.txt && chmod 600 /var/www/splaro/.env'
  fi
  on "$NEW" 'test -s /var/www/splaro/.env && ls /etc/letsencrypt/live/ | grep -v README' | sed 's/^/  cert: /'
  ok ".env + certificates in place"

  step "3/7 Server stack (provision.sh)"
  on "$NEW" 'bash /var/www/splaro/infrastructure/vps/provision.sh' | grep -E '^\[provision' | sed 's/^/  /'
  on "$NEW" 'rm -f /etc/nginx/sites-enabled/default'
fi

if [ "$MODE" = cutover ]; then
  step "Cutover — stopping writes on the old box"
  confirm "Stop the API and workers on $OLD now? (site shows errors until DNS/forwarding is live, ~2 min)"
  # Marker first: the watchdog, deploy gate and backup jobs on the old box all
  # stand down for good once it exists, so nothing there revives or overwrites.
  on "$OLD" "echo 'moved to $NEW on \$(date -I)' > /etc/splaro-retired; pm2 stop splaro-api splaro-worker splaro-mcp splaro-print >/dev/null 2>&1; echo stopped"
  on "$NEW" 'pm2 stop all >/dev/null 2>&1 || true'
fi

step "4/7 Database"
on "$NEW" 'mkdir -p /root/move && chmod 700 /root/move'
if [ "$SOURCE" = live ]; then
  on "$OLD" 'sudo -u postgres /usr/lib/postgresql/16/bin/pg_dump -Fc --no-owner --no-privileges splaro_db' | on "$NEW" 'cat > /root/move/db.dump'
elif [ -n "$SNAPSHOT" ]; then
  # Daily db snapshots are age-encrypted to this Mac's key (older ones are plain).
  snap="$(mktemp)"
  psql "$NURL" -XAt -c "select encode(data,'base64') from splaro_ops.snapshots where kind='db' and taken_at::date = '$SNAPSHOT'::date order by taken_at desc limit 1" \
    | base64 -d > "$snap"
  [ -s "$snap" ] || { rm -f "$snap"; die "no db snapshot for $SNAPSHOT in Neon"; }
  if head -c 21 "$snap" | grep -q 'age-encryption.org/v1'; then
    age -d -i "$KEY" "$snap" | on "$NEW" 'cat > /root/move/db.dump'
  else
    on "$NEW" 'cat > /root/move/db.dump' < "$snap"
  fi
  rm -f "$snap"
else
  on "$NEW" "bash -s" <<EOS
$RLIB
\$PG/pg_dump -Fc --no-owner --no-privileges --schema=public $(printf %q "$NURL") > /root/move/db.dump
EOS
fi
on "$NEW" "bash -s" <<EOS
$RLIB
eval "\$(dbparts)"
\$PG/pg_restore --list /root/move/db.dump >/dev/null
systemctl is-active --quiet postgresql || systemctl start postgresql
sudo -u postgres \$PG/dropdb --if-exists --force "\$DB_NAME"
sudo -u postgres \$PG/createdb -O "\$DB_USER" "\$DB_NAME"
sudo -u postgres \$PG/psql -q -d "\$DB_NAME" -c "ALTER SCHEMA public OWNER TO \"\$DB_USER\"; REVOKE ALL ON DATABASE \"\$DB_NAME\" FROM PUBLIC;"
PGPASSWORD="\$DB_PASS" \$PG/pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error -h 127.0.0.1 -U "\$DB_USER" -d "\$DB_NAME" /root/move/db.dump
a="\$(dump_counts /root/move/db.dump)"; b="\$(db_counts "\$DB_NAME")"
if [ "\$a" = "\$b" ]; then
  echo "  ✔ restored: \$(grep -c . <<<"\$a") tables, \$(awk -F'|' '{s+=\$2} END {print s}' <<<"\$a") rows — every table matches the dump"
else
  echo "  ✘ row counts differ:"; diff <(echo "\$a") <(echo "\$b") | head; exit 1
fi
EOS

step "5/7 Uploads"
if [ "$SOURCE" = live ]; then
  on "$OLD" 'tar -C /var/www/splaro-shared -cf - uploads' | on "$NEW" 'mkdir -p /var/www/splaro-shared && tar -C /var/www/splaro-shared -xf -'
else
  on "$NEW" "bash -s" <<EOS
$RLIB
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="\$(envget CLOUDFLARE_R2_ACCESS_KEY)" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="\$(envget CLOUDFLARE_R2_SECRET_KEY)" RCLONE_CONFIG_R2_ENDPOINT="\$(envget CLOUDFLARE_R2_ENDPOINT)"
rclone copy "r2:\$(envget CLOUDFLARE_R2_BUCKET)/uploads" /var/www/splaro-shared/uploads --transfers 16 -q
EOS
fi
on "$NEW" 'find /var/www/splaro-shared/uploads -type d -exec chmod 755 {} + ; find /var/www/splaro-shared/uploads -type f -exec chmod 644 {} + ; echo "  ✔ $(find /var/www/splaro-shared/uploads -type f | wc -l) upload files"'

if [ "$MODE" = move ]; then
  step "6/7 Build + start (deploy.sh — same script GitHub runs)"
  SHA="$(git ls-remote "$REPO_URL" refs/heads/main | cut -f1)"
  on "$NEW" "cd /var/www/splaro && SPLARO_REPO_SSH=$REPO_URL SPLARO_DEPLOY_SHA=$SHA bash infrastructure/vps/deploy.sh 2>&1 | grep -E 'DEPLOY|Health|ERROR|healthy|Blue/green release active|ops installed' | sed 's/^/  /'"
else
  step "6/7 Start apps on the new box"
  on "$NEW" 'cd /var/www/splaro && set -a && . ./.env && set +a && export SPLARO_LOG_DIR=/var/log/splaro && pm2 startOrReload infrastructure/pm2/ecosystem.config.js --update-env >/dev/null && pm2 save >/dev/null && echo "  ✔ pm2 started"'
fi

step "7/7 Verify the new box (through its own IP, before DNS)"
sleep 5
for h in "$DOMAIN/" "admin.$DOMAIN/login" "api.$DOMAIN/api/v1/health"; do
  host="${h%%/*}"
  c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 --resolve "$host:443:$NEW" "https://$h" || true)"
  [ "$c" = 200 ] && ok "https://$h → $c" || bad "https://$h → $c"
done
imgs="$(on "$NEW" "sudo -u postgres psql -d splaro_db -XAt -c 'select url from \"ProductImage\" order by random() limit 20'" || true)"
n_ok=0; n_all=0
while read -r u; do
  [ -n "$u" ] || continue; n_all=$((n_all + 1))
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 --resolve "$DOMAIN:443:$NEW" "https://$DOMAIN$u")" = 200 ] && n_ok=$((n_ok + 1))
done <<<"$imgs"
[ "$n_ok" = "$n_all" ] && ok "product images: $n_ok/$n_all sampled load" || bad "product images: $n_ok/$n_all sampled load"
dec="$(on "$NEW" 'node /var/www/splaro/infrastructure/vps/ops/check-integration-keys.mjs 2>/dev/null' || true)"
[[ "$dec" =~ ^([0-9]+)/([0-9]+)$ ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] \
  && ok "saved integration keys (courier, AI…) decrypt: $dec" || bad "saved integration keys decrypt: $dec"

echo
if [ "$FAILS" != 0 ]; then echo "${c_bad}$FAILS check(s) failed — the old box is untouched and still live.${c_end}"; exit 1; fi

if [ "$MODE" = cutover ]; then
  step "Old box now forwards to the new box"
  on "$OLD" "bash -s" <<EOS
set -euo pipefail
cp -a /etc/nginx/sites-available/splaro.co.conf /root/splaro.co.conf.before-move
cat > /etc/nginx/sites-available/splaro.co.conf <<NGX
# Moved to $NEW on $(date -I). Forwards everything until DNS has switched.
server { listen 80; listen [::]:80; server_name $DOMAIN www.$DOMAIN admin.$DOMAIN api.$DOMAIN;
  location / { proxy_pass http://$NEW; proxy_set_header Host \\\$host; proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for; } }
server { listen 443 ssl; listen [::]:443 ssl; http2 on; server_name $DOMAIN www.$DOMAIN admin.$DOMAIN api.$DOMAIN;
  ssl_certificate /etc/letsencrypt/live/$DOMAIN/fullchain.pem; ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
  client_max_body_size 64m;
  location / { proxy_pass https://$NEW; proxy_ssl_server_name on; proxy_ssl_name \\\$host; proxy_set_header Host \\\$host;
    proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto https; } }
NGX
nginx -t -q && systemctl reload nginx
pm2 stop all >/dev/null 2>&1 || true; pm2 save --force >/dev/null 2>&1 || true
echo "  ✔ old box forwards $DOMAIN, www, admin, api → $NEW; its apps are stopped"
EOS
  step "New box takes over the off-site mirror"
  on "$NEW" 'SPLARO_MIRROR_TAKEOVER=1 /opt/splaro/ops/db-backup.sh >/dev/null 2>&1; cat /var/lib/splaro/backup-status.json 2>/dev/null' \
    | python3 -c 'import json,sys
s = json.load(sys.stdin); m = s["mirrors"]
print("  " + (", ".join("%s %s" % (k, v["state"]) for k, v in m.items()) or "no mirror configured") + " — products %s, orders %s" % (s["products"], s["orders"]))' \
    || info "first backup on the new box did not report — run pnpm vps:check after DNS"
  echo
  echo "Now switch the DNS A records of $DOMAIN, www.$DOMAIN, admin.$DOMAIN, api.$DOMAIN to $NEW."
  echo "Nothing breaks while DNS spreads — the old box forwards. Then run:"
  echo "  pnpm vps:move -- --to $NEW --finish"
else
  echo "${c_ok}New box $NEW is built and verified.${c_end} The old box is untouched."
  if [ "$SOURCE" = live ]; then
    echo "Next (2–3 min of writes paused, no downtime after):  pnpm vps:move -- --to $NEW --cutover"
  else
    echo "Old box is gone, so: switch the DNS A records of $DOMAIN, www, admin, api to $NEW, then:"
    echo "  pnpm vps:move -- --to $NEW --finish"
  fi
fi
