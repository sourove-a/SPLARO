#!/bin/bash
# SPLARO — forced command for the GitHub Actions SSH key.
# Installed to /opt/splaro/gh-deploy-gate.sh; authorized_keys pins the key to it:
#   restrict,command="/opt/splaro/gh-deploy-gate.sh" ssh-ed25519 AAAA… splaro-github-actions
#
# Whatever the workflow asks to run, this key can do exactly one thing: deploy
# a commit that is already on origin/main (deploy-wrapper.sh refuses others).
# "restrict" also blocks shells, port/agent/X11 forwarding and PTYs, so a
# leaked GitHub secret cannot be used to log in to the server.
set -euo pipefail
LOG=/var/log/splaro/gh-deploy-gate.log
req="${SSH_ORIGINAL_COMMAND:-}"
from="${SSH_CLIENT%% *}"

# Retired by move-vps.sh --cutover: production lives elsewhere now. Deploying
# here would restart old apps and reinstall the backup jobs.
if [ -f /etc/splaro-retired ]; then
  echo "$(date -Is) REFUSED from=$from (server retired)" >> "$LOG"
  echo "gate: refused — this server is retired: $(cat /etc/splaro-retired)" >&2
  exit 3
fi

# Health check used by setup scripts: proves the key + gate work, deploys nothing.
if [[ "$req" == *SPLARO_GATE_PING* ]]; then
  echo "gate ok host=$(hostname) deploy.sh=$([ -x /opt/splaro/deploy.sh ] && echo yes || echo no)"
  exit 0
fi

# appleboy/ssh-action sends `envs: DEPLOY_SHA` as  export DEPLOY_SHA='<40 hex>'
sha="$(grep -oE "DEPLOY_SHA=[\"']?[0-9a-f]{40}" <<<"$req" | grep -oE '[0-9a-f]{40}' | head -1 || true)"
if [ -z "$sha" ]; then
  echo "$(date -Is) REFUSED from=$from (no DEPLOY_SHA)" >> "$LOG"
  echo "gate: refused — this key only runs deploys (DEPLOY_SHA missing)" >&2
  exit 2
fi
echo "$(date -Is) DEPLOY sha=$sha from=$from" >> "$LOG"
# Tell the file watch (ops/file-watch.sh) this login session is a deploy, so
# the deploy reading .env and rewriting /opt/splaro is not reported as an intruder.
if [ -r /proc/self/sessionid ]; then
  { cat /proc/self/sessionid; echo; } >> /var/lib/splaro/gate-sessions 2>/dev/null || true
  tail -n 500 /var/lib/splaro/gate-sessions > /var/lib/splaro/gate-sessions.tmp 2>/dev/null \
    && mv /var/lib/splaro/gate-sessions.tmp /var/lib/splaro/gate-sessions
fi
export SPLARO_DEPLOY_SHA="$sha"
exec /bin/bash /opt/splaro/deploy.sh
