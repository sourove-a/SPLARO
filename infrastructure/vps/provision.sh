#!/usr/bin/env bash
# SPLARO — turn a fresh Ubuntu 24.04 VPS into the production stack (idempotent).
# Matches the live box as of 2026-12-09: Node 20 (NodeSource), pnpm (repo's
# packageManager), PM2 under systemd, PostgreSQL 16 (PGDG), Redis 7, nginx,
# certbot, key-only SSH, ufw 22/80/443, fail2ban, 4 GB swap, age + rclone.
#
# Run as root. move-vps.sh runs it for you; by hand:
#   bash infrastructure/vps/provision.sh
#
# Never locks you out: SSH passwords are switched off only when
# /root/.ssh/authorized_keys already holds a key.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
log() { echo "[provision $(date '+%H:%M:%S')] $*"; }
die() { echo "[provision] ERROR: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "run as root"
. /etc/os-release
[ "${VERSION_ID:-}" = "24.04" ] || log "WARN: tested on Ubuntu 24.04, this is ${PRETTY_NAME:-unknown}"

APP_DIR="${SPLARO_APP_DIR:-/var/www/splaro}"
REPO_DIR="$(cd "$(dirname "$0")/../.." 2>/dev/null && pwd || echo "$APP_DIR")"
PNPM_VERSION="$(sed -nE 's/.*"packageManager": *"pnpm@([0-9.]+).*/\1/p' "$REPO_DIR/package.json" 2>/dev/null | head -1)"
PNPM_VERSION="${PNPM_VERSION:-9.4.0}"
APT=(apt-get -o DPkg::Lock::Timeout=300 -y -q)

# ── SSH: key-only (only if a key is already authorized) ───────
if grep -qE '^(ssh-|ecdsa-|sk-)' /root/.ssh/authorized_keys 2>/dev/null; then
  cat > /etc/ssh/sshd_config.d/00-splaro-hardening.conf <<'SSHD'
# SPLARO hardening — key-only SSH. Loaded first, so it overrides 50-cloud-init.conf.
PermitRootLogin prohibit-password
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
PermitEmptyPasswords no
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
SSHD
  sshd -t && systemctl reload ssh
  passwd -l root >/dev/null 2>&1 || true
  id ubuntu >/dev/null 2>&1 && passwd -l ubuntu >/dev/null 2>&1 || true
  log "SSH key-only, passwords locked"
else
  log "WARN: no SSH key in /root/.ssh/authorized_keys — leaving password login on"
fi

# ── packages ───────────────────────────────────────────────────
log "apt packages"
"${APT[@]}" update
"${APT[@]}" install curl wget git unzip jq build-essential ca-certificates gnupg lsb-release \
  ufw fail2ban nginx certbot python3-certbot-nginx redis-server postgresql-common age rclone \
  libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libxkbcommon0 libxcomposite1 \
  libxdamage1 libxfixes3 libxrandr2 libgbm1 libpango-1.0-0 libcairo2 libasound2t64 fonts-liberation

if ! dpkg -s postgresql-16 >/dev/null 2>&1; then
  log "PostgreSQL 16 (PGDG)"
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  "${APT[@]}" install postgresql-16
fi
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" != "20" ]; then
  log "Node 20 (NodeSource)"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  "${APT[@]}" install nodejs
fi
log "pnpm@$PNPM_VERSION + pm2"
npm install -g --silent "pnpm@$PNPM_VERSION" pm2 >/dev/null
pm2 startup systemd -u root --hp /root >/dev/null
systemctl enable --now postgresql redis-server nginx fail2ban >/dev/null 2>&1

# ── swap 4 GB ──────────────────────────────────────────────────
if ! swapon --show | grep -q .; then
  [ -f /swapfile ] || { fallocate -l 4G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; }
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  log "swap 4G on"
fi

# ── firewall + fail2ban ────────────────────────────────────────
ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
if [ ! -f /etc/fail2ban/jail.local ]; then
  cat > /etc/fail2ban/jail.local <<'F2B'
[DEFAULT]
banaction = nftables
banaction_allports = nftables[type=allports]
backend = systemd

[sshd]
enabled = true
maxretry = 3
findtime = 10m
bantime = 1h
F2B
  systemctl restart fail2ban
fi
log "ufw 22/80/443, fail2ban sshd 3 tries / 1 h"

# ── folders ────────────────────────────────────────────────────
install -d -m 755 /var/www /var/www/splaro-shared /var/www/splaro-shared/uploads /var/www/certbot /var/log/splaro
install -d -m 700 /opt/splaro /var/backups/splaro /var/lib/splaro

# ── database role + db from .env (when the .env is already in place) ──
if [ -f "$APP_DIR/.env" ]; then
  DBURL="$(grep -E '^DATABASE_URL=' "$APP_DIR/.env" | tail -1 | cut -d= -f2- | tr -d '"'"'")"
  eval "$(python3 - "$DBURL" <<'PY'
import sys, shlex, urllib.parse as u
p = u.urlparse(sys.argv[1])
print("DB_USER=%s DB_PASS=%s DB_NAME=%s DB_HOST=%s" % tuple(shlex.quote(x or "") for x in (
    u.unquote(p.username or ""), u.unquote(p.password or ""), p.path.lstrip("/"), p.hostname or "")))
PY
)"
  if [ "$DB_HOST" = "127.0.0.1" ] || [ "$DB_HOST" = "localhost" ]; then
    sudo -u postgres psql -v ON_ERROR_STOP=1 -q -v u="$DB_USER" -v p="$DB_PASS" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'u', :'p') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'u') \gexec
SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', :'u', :'p') \gexec
SQL
    if ! sudo -u postgres psql -Atc "select 1 from pg_database where datname='$DB_NAME'" | grep -q 1; then
      sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
      sudo -u postgres psql -q -d "$DB_NAME" -c "ALTER SCHEMA public OWNER TO \"$DB_USER\"; REVOKE ALL ON DATABASE \"$DB_NAME\" FROM PUBLIC;"
    fi
    log "postgres role $DB_USER + database $DB_NAME ready"
  fi
fi

log "done — node $(node -v), pnpm $(pnpm -v), pm2 $(pm2 -v), $(psql --version | awk '{print $1,$3}'), redis $(redis-server --version | awk '{print $3}')"
