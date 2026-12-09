#!/bin/bash
# SPLARO VPS — GitHub auto-deploy keys (run on the VPS as root, idempotent).
#
#   /root/.ssh/github_actions   GitHub Actions → this VPS. Pinned in
#                               authorized_keys to /opt/splaro/gh-deploy-gate.sh
#                               with "restrict": it can only deploy a commit that
#                               is on origin/main — no shell, no forwarding.
#   /root/.ssh/github_deploy    this VPS → GitHub (read-only deploy key, git pull)
#
# Nothing secret is printed. Upload the keys to GitHub from the Mac:
#   VPS_HOST=<ip> pnpm setup:github-deploy:sync
set -euo pipefail

APP_DIR="${SPLARO_APP_DIR:-/var/www/splaro}"
KEY_DIR=/root/.ssh
ACTIONS_KEY="$KEY_DIR/github_actions"
GIT_KEY="$KEY_DIR/github_deploy"
log() { echo "[github-setup] $*"; }
[ "$(id -u)" -eq 0 ] || { echo "Run as root"; exit 1; }

install -d -m 700 "$KEY_DIR" /opt/splaro
install -d -m 755 /var/log/splaro
[ -f "$ACTIONS_KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "splaro-github-actions@$(hostname)" -f "$ACTIONS_KEY"
[ -f "$GIT_KEY" ]     || ssh-keygen -q -t ed25519 -N "" -C "splaro-vps-git@$(hostname)" -f "$GIT_KEY"
touch "$KEY_DIR/authorized_keys"; chmod 600 "$KEY_DIR/authorized_keys"

cat > "$KEY_DIR/config" <<EOF
Host github.com
  HostName github.com
  User git
  IdentityFile $GIT_KEY
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
EOF
chmod 600 "$KEY_DIR/config"

# Deploy entry, gate and the restricted authorized_keys line all come from
# install-ops.sh, which deploy.sh also runs on every release.
bash "$APP_DIR/infrastructure/vps/install-ops.sh"

grep -qF "command=\"/opt/splaro/gh-deploy-gate.sh\"" "$KEY_DIR/authorized_keys" \
  && log "Actions key authorized (restricted to the deploy gate)" \
  || { log "ERROR: Actions key not authorized"; exit 1; }
log "Deploy key (public, read-only): $(cat "$GIT_KEY.pub")"
log "Next, on the Mac: VPS_HOST=<this ip> pnpm setup:github-deploy:sync"
