#!/usr/bin/env bash
# SPLARO server kit — everything a new VPS needs that is NOT in git or the DB:
#   .env (all secrets), /etc/letsencrypt (TLS certs + account), nginx site +
#   snippets, /root/.splaro-mirrors, crontab, fail2ban + sshd hardening.
#
# The kit is encrypted with age to the owner's SSH key(s) listed in
# /opt/splaro/ops/recipients.txt (from infrastructure/vps/authorized-keys/).
# Only that private key (~/.ssh/splaro_vps on the owner's Mac) can open it;
# this server cannot decrypt its own kit.
#
# Stored: /var/backups/splaro/kit (14 kept) + each mirror's
# splaro_ops.snapshots (kind=kit, 30 kept).
# Rebuilt when any kit file changes (checked hourly by db-backup) or daily.
#
#   server-kit.sh            build if changed (or older than 24 h)
#   server-kit.sh --force    always build
set -euo pipefail
umask 077
OPS_NAME=server-kit
# shellcheck source=common.sh
. "$(dirname "$(readlink -f "$0")")/common.sh"
ops_lock server-kit

RECIPIENTS="${SPLARO_KIT_RECIPIENTS:-/opt/splaro/ops/recipients.txt}"
KIT_DIR="$SPLARO_BACKUP_DIR/kit"
FP_FILE="$SPLARO_STATE_DIR/kit-fingerprint"
mkdir -p "$KIT_DIR"

trap 'alert_fail server-kit "server kit build failed at line $LINENO — see /var/log/splaro/server-kit.log"' ERR

command -v age >/dev/null || { alert_fail server-kit "age is not installed — run install-ops.sh"; exit 1; }
[ -s "$RECIPIENTS" ] || { alert_fail server-kit "no kit recipients ($RECIPIENTS)"; exit 1; }

PATHS=(
  /var/www/splaro/.env
  /root/.splaro-mirrors
  /etc/letsencrypt
  /etc/nginx/sites-available/splaro.co.conf
  /etc/nginx/snippets
  /etc/ssh/sshd_config.d/00-splaro-hardening.conf
  /etc/fail2ban/jail.local
  /etc/fail2ban/jail.d
  /etc/cron.d/splaro-ops
)
EXISTING=()
for p in "${PATHS[@]}"; do [ -e "$p" ] && EXISTING+=("$p"); done

# Fingerprint of everything that goes in (content + names), plus root crontab.
FP="$( { tar -cf - --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner "${EXISTING[@]}" 2>/dev/null; crontab -l 2>/dev/null; } | sha256sum | cut -d' ' -f1)"
LAST_FP="$(cat "$FP_FILE" 2>/dev/null || true)"
NEWEST="$(ls -t "$KIT_DIR"/server-kit-*.tar.gz.age 2>/dev/null | head -1 || true)"
if [ "${1:-}" != "--force" ] && [ "$FP" = "$LAST_FP" ] && [ -n "$NEWEST" ] \
   && [ "$(find "$NEWEST" -mmin -1440 | wc -l)" -gt 0 ]; then
  ops_log "unchanged since $(basename "$NEWEST") — nothing to do"
  exit 0
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
crontab -l > "$STAGE/root-crontab.txt" 2>/dev/null || : > "$STAGE/root-crontab.txt"
cat > "$STAGE/KIT-INFO.txt" <<INFO
host=$(hostname)
ip=$(hostname -I 2>/dev/null | awk '{print $1}')
built=$(date -Is)
git=$(git -C /var/www/splaro rev-parse HEAD 2>/dev/null || echo unknown)
postgres=$(psql_q "$SPLARO_DB" 'show server_version' 2>/dev/null || echo unknown)
files=${EXISTING[*]}
INFO

OUT="$KIT_DIR/server-kit-$(date +%F-%H%M).tar.gz.age"
tar -czf - "${EXISTING[@]}" -C "$STAGE" root-crontab.txt KIT-INFO.txt 2>/dev/null \
  | age -R "$RECIPIENTS" -o "$OUT.part"
mv "$OUT.part" "$OUT"
# age output must start with its header — a cheap sanity check without the key.
head -c 21 "$OUT" | grep -q 'age-encryption.org/v1' || { alert_fail server-kit "kit file is not age-encrypted"; exit 1; }
ops_log "kit → $OUT ($(du -h "$OUT" | cut -f1), ${#EXISTING[@]} paths)"
find "$KIT_DIR" -name 'server-kit-*.tar.gz.age' -mtime +14 -delete

stored=0
for name in $(mirror_names); do
  # A non-primary server's kit (old box mid-move, revived dead box) must not
  # become the "newest kit" a rescue would restore.
  if ! mirror_is_mine "$(mirror_url "$name")"; then
    ops_log "$name belongs to another server — kit kept locally only"; continue
  fi
  if mirror_store_blob "$(mirror_url "$name")" kit 30 "$OUT"; then
    ops_log "kit stored in $name"; stored=$((stored + 1))
  else
    alert_fail server-kit "could not store server kit in $name"; exit 1
  fi
done
echo "$FP" > "$FP_FILE"
alert_ok server-kit "server kit backup recovered"
ops_log "done (mirrors: $stored)"
