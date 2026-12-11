#!/bin/sh
# PAM session hook: Telegram alert on every SSH login to this VPS.
# Installed to /opt/splaro/ssh-login-alert.sh by install-ops.sh; wired into
# /etc/pam.d/sshd as: session optional pam_exec.so quiet /opt/splaro/ssh-login-alert.sh
[ "$PAM_TYPE" = "open_session" ] || exit 0
# Telegram-only copy (install-ops.sh) first: reading .env here would make the
# file watch report every login twice.
ENV=/etc/splaro/telegram.env
[ -r "$ENV" ] || ENV=/var/www/splaro/.env
[ -r "$ENV" ] || exit 0
TOK="$(grep -E '^TELEGRAM_BOT_TOKEN=' "$ENV" | cut -d= -f2-)"
CHAT="$(grep -E '^TELEGRAM_ADMIN_CHAT_ID=' "$ENV" | cut -d= -f2-)"
[ -n "$CHAT" ] || CHAT="$(grep -E '^TELEGRAM_ADMIN_USER_ID=' "$ENV" | cut -d= -f2-)"
[ -n "$TOK" ] && [ -n "$CHAT" ] || exit 0
MSG="🔐 SSH login on SPLARO VPS $(hostname)
user: ${PAM_USER}
from: ${PAM_RHOST:-unknown}
time: $(date '+%F %T %Z')
If this was not you or a GitHub deploy, act now."
( curl -s -m 10 -o /dev/null "https://api.telegram.org/bot${TOK}/sendMessage" \
    --data-urlencode "chat_id=${CHAT}" --data-urlencode "text=${MSG}" & ) >/dev/null 2>&1
exit 0
