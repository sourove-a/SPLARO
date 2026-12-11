#!/usr/bin/env bash
# SPLARO — install server ops from this checkout (idempotent).
#
#   backups      /opt/splaro/ops/db-backup.sh      hourly  :17
#   server kit   /opt/splaro/ops/server-kit.sh     daily   03:47 (+ hourly if changed)
#   uploads→R2   /opt/splaro/ops/uploads-sync.sh   hourly  :37
#   drill        /opt/splaro/ops/backup-drill.sh   Sunday  04:30
#   watchdog     /usr/local/bin/splaro-watchdog    every 5 min + @reboot
#   deploy gate  /opt/splaro/gh-deploy-gate.sh     (GitHub Actions key, restricted)
#   deploy entry /opt/splaro/deploy.sh             (deploy-wrapper.sh)
#   SSH alert    /opt/splaro/ssh-login-alert.sh    (PAM → Telegram)
#   file watch   /opt/splaro/ops/file-watch.sh     (auditd plugin → Telegram)
#
# deploy.sh runs this on every release, so the server always matches git and a
# brand-new VPS gets all of it on its first deploy.
#
#   bash infrastructure/vps/install-ops.sh
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
log() { echo "[install-ops] $*"; }
[ "$(id -u)" -eq 0 ] || { echo "run as root"; exit 1; }

# ── packages: age (kit encryption), rclone (R2) ───────────────
need=()
command -v age >/dev/null || need+=(age)
command -v rclone >/dev/null || need+=(rclone)
command -v auditctl >/dev/null || need+=(auditd)
if [ "${#need[@]}" -gt 0 ]; then
  log "apt install ${need[*]}"
  DEBIAN_FRONTEND=noninteractive timeout 600 apt-get -o DPkg::Lock::Timeout=180 install -y -q "${need[@]}" >/dev/null \
    || log "WARN: could not install ${need[*]} — kit/R2 jobs will alert until fixed"
fi

# ── files ──────────────────────────────────────────────────────
install -d -m 700 /opt/splaro /opt/splaro/ops /var/lib/splaro /var/backups/splaro
install -d -m 755 /var/log/splaro
for f in common.sh db-backup.sh server-kit.sh uploads-sync.sh backup-drill.sh; do
  install -m 700 "$SRC/ops/$f" "/opt/splaro/ops/$f"
done
# auditd refuses a plugin that is not exactly mode 0750.
install -m 750 "$SRC/ops/file-watch.sh" /opt/splaro/ops/file-watch.sh
# Who can open the server kit: the owner's SSH key(s), same as SSH access.
cat "$SRC"/authorized-keys/*.pub > /opt/splaro/ops/recipients.txt.new
chmod 600 /opt/splaro/ops/recipients.txt.new
mv /opt/splaro/ops/recipients.txt.new /opt/splaro/ops/recipients.txt
# `install` writes a new inode, so replacing deploy.sh is safe even while the
# running deploy is executing the old one.
install -m 700 "$SRC/deploy-wrapper.sh" /opt/splaro/deploy.sh
install -m 700 "$SRC/gh-deploy-gate.sh" /opt/splaro/gh-deploy-gate.sh
install -m 755 "$SRC/ssh-login-alert.sh" /opt/splaro/ssh-login-alert.sh
install -m 755 "$SRC/splaro-watchdog.sh" /usr/local/bin/splaro-watchdog
ln -sfn /opt/splaro/ops/db-backup.sh /opt/splaro/splaro-db-backup.sh   # old path

# ── Telegram alert on every SSH login ─────────────────────────
if [ -f /etc/pam.d/sshd ] && ! grep -q 'ssh-login-alert' /etc/pam.d/sshd; then
  echo 'session optional pam_exec.so quiet /opt/splaro/ssh-login-alert.sh' >> /etc/pam.d/sshd
fi

# ── file watch: auditd reports reads of secrets/backups ───────
# Telegram-only copy of the bot credentials for the watch + SSH login alert,
# so alerting never has to read the watched .env.
if [ -r /var/www/splaro/.env ]; then
  install -d -m 700 /etc/splaro
  grep -E '^TELEGRAM_(BOT_TOKEN|ADMIN_CHAT_ID|ADMIN_USER_ID)=' /var/www/splaro/.env > /etc/splaro/telegram.env.new || true
  chmod 600 /etc/splaro/telegram.env.new
  mv /etc/splaro/telegram.env.new /etc/splaro/telegram.env
fi
touch /var/lib/splaro/gate-sessions && chmod 600 /var/lib/splaro/gate-sessions
if command -v auditctl >/dev/null && [ -d /etc/audit/rules.d ]; then
  changed=0
  cmp -s "$SRC/audit/90-splaro.rules" /etc/audit/rules.d/90-splaro.rules || changed=1
  cmp -s "$SRC/audit/splaro-watch.conf" /etc/audit/plugins.d/splaro-watch.conf || changed=1
  install -m 640 "$SRC/audit/90-splaro.rules" /etc/audit/rules.d/90-splaro.rules
  install -m 640 "$SRC/audit/splaro-watch.conf" /etc/audit/plugins.d/splaro-watch.conf
  systemctl enable --quiet auditd 2>/dev/null || true
  if [ "$changed" = 1 ] || ! systemctl is-active --quiet auditd; then
    augenrules --load >/dev/null 2>&1 || log "WARN: augenrules failed"
    # auditd only rereads plugins on restart; "service" is the supported way.
    service auditd restart >/dev/null 2>&1 || systemctl restart auditd || log "WARN: auditd restart failed"
    log "file watch rules loaded"
  fi
fi

# ── GitHub Actions key may only run the deploy gate ───────────
if [ -f /root/.ssh/github_actions.pub ] && [ -f /root/.ssh/authorized_keys ]; then
  pub="$(cat /root/.ssh/github_actions.pub)"
  want="restrict,command=\"/opt/splaro/gh-deploy-gate.sh\" $pub"
  if ! grep -qxF "$want" /root/.ssh/authorized_keys; then
    { grep -vF "$(awk '{print $2}' /root/.ssh/github_actions.pub)" /root/.ssh/authorized_keys || true; echo "$want"; } \
      > /root/.ssh/authorized_keys.new
    chmod 600 /root/.ssh/authorized_keys.new
    mv /root/.ssh/authorized_keys.new /root/.ssh/authorized_keys
    log "GitHub Actions key restricted to the deploy gate"
  fi
fi

# ── schedule ───────────────────────────────────────────────────
cat > /etc/cron.d/splaro-ops.new <<'CRON'
# SPLARO server ops — written by infrastructure/vps/install-ops.sh (do not edit here)
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/5 * * * * root /usr/local/bin/splaro-watchdog >/dev/null 2>&1
@reboot     root sleep 60 && /usr/local/bin/splaro-watchdog >/dev/null 2>&1
17 * * * *  root /opt/splaro/ops/db-backup.sh    >> /var/log/splaro/db-backup.log 2>&1
37 * * * *  root /opt/splaro/ops/uploads-sync.sh >> /var/log/splaro/uploads-sync.log 2>&1
47 3 * * *  root /opt/splaro/ops/server-kit.sh   >> /var/log/splaro/server-kit.log 2>&1
30 4 * * 0  root /opt/splaro/ops/backup-drill.sh >> /var/log/splaro/backup-drill.log 2>&1
CRON
chmod 644 /etc/cron.d/splaro-ops.new
mv /etc/cron.d/splaro-ops.new /etc/cron.d/splaro-ops
# Root-crontab lines for the same jobs from older setups would run them twice.
if crontab -l >/dev/null 2>&1; then
  crontab -l | grep -vE 'splaro-db-backup\.sh|splaro-watchdog|scripts/backup-db\.sh|backup-local-only\.sh' | crontab - || true
fi
log "ops installed — cron: /etc/cron.d/splaro-ops"
