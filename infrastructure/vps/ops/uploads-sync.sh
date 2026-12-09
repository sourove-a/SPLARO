#!/usr/bin/env bash
# SPLARO uploads → Cloudflare R2, hourly.
#
# Admin uploads already push each file to R2 in the background, best-effort;
# a failed push was silent. This copies anything R2 is missing (never deletes
# from R2, never overwrites) and then checks that every local file is there.
# R2 keys mirror the URL path: /uploads/media/x.webp → uploads/media/x.webp,
# the same keys nginx falls back to (snippets/splaro-r2-fallback.conf).
#
# Credentials come from the app .env (CLOUDFLARE_R2_*); rclone gets them
# through environment variables, so no rclone config file holds secrets.
set -euo pipefail
OPS_NAME=uploads-sync
# shellcheck source=common.sh
. "$(dirname "$(readlink -f "$0")")/common.sh"
ops_lock uploads-sync

UPLOADS="${UPLOAD_DIR:-/var/www/splaro-shared/uploads}"
STATUS="$SPLARO_STATE_DIR/uploads-status.json"
# A failed run must never leave the last good status in place (vps:check reads it).
on_err() {
  printf '{"at":"%s","local_files":0,"missing_in_r2":-1,"error":"crashed at line %s"}\n' "$(date -Is)" "$1" > "$STATUS"
  alert_fail uploads-sync "uploads → R2 sync crashed at line $1 — see /var/log/splaro/uploads-sync.log"
}
trap 'on_err $LINENO' ERR

command -v rclone >/dev/null || { alert_fail uploads-sync "rclone is not installed — run install-ops.sh"; exit 1; }
BUCKET="$(env_get CLOUDFLARE_R2_BUCKET)"
export RCLONE_CONFIG_R2_TYPE=s3
export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$(env_get CLOUDFLARE_R2_ACCESS_KEY)"
export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$(env_get CLOUDFLARE_R2_SECRET_KEY)"
export RCLONE_CONFIG_R2_ENDPOINT="$(env_get CLOUDFLARE_R2_ENDPOINT)"
export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
if [ -z "$BUCKET" ] || [ -z "$RCLONE_CONFIG_R2_ACCESS_KEY_ID" ] || [ -z "$RCLONE_CONFIG_R2_ENDPOINT" ]; then
  alert_fail uploads-sync "R2 is not configured in .env — uploads exist on this server only"
  exit 1
fi
[ -d "$UPLOADS" ] || { ops_log "no $UPLOADS yet"; exit 0; }

# In-progress / crash-leftover files of the admin upload pipeline are never
# public (.upload.tmp, .w480.tmp.webp, .original.tmp …) — skip them.
FILTER=(--exclude '*.part' --exclude '*.part.*' --exclude '.splaro-upload-*' --exclude '*.pending'
        --exclude '*.tmp' --exclude '*.tmp.*')
LOCAL_N="$(find "$UPLOADS" -type f ! -name '*.part*' ! -name '.splaro-upload-*' ! -name '*.pending' \
  ! -name '*.tmp' ! -name '*.tmp.*' | wc -l)"

ops_log "copy missing files → r2:$BUCKET/uploads ($LOCAL_N local files)"
rclone copy "$UPLOADS" "r2:$BUCKET/uploads" --ignore-existing "${FILTER[@]}" \
  --transfers 8 --checkers 16 --retries 3 --low-level-retries 5 --stats-one-line --stats 0 -q

# Every local file must now exist in R2 (same size). One-way: R2 may hold more.
# Count confirmed matches ("= path") rather than reported misses, so a check
# that errors out (auth, network) shows up as missing files, never as "all ok".
MATCHED="$(rclone check "$UPLOADS" "r2:$BUCKET/uploads" --one-way --size-only "${FILTER[@]}" --combined - 2>/dev/null \
  | grep -c '^= ' || true)"
MISSING=$((LOCAL_N - ${MATCHED:-0}))
cat > "$STATUS.tmp" <<JSON
{"at":"$(date -Is)","local_files":$LOCAL_N,"missing_in_r2":$MISSING}
JSON
mv "$STATUS.tmp" "$STATUS"

if [ "$MISSING" -gt 0 ]; then
  alert_fail uploads-sync "$MISSING upload file(s) still missing in R2 after sync"
  exit 1
fi
alert_ok uploads-sync "uploads → R2 sync recovered"
ops_log "ok — all $LOCAL_N local files are in R2"
