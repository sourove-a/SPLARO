#!/bin/bash
# SPLARO file watch — auditd plugin: Telegram alert when someone reads the
# server's secrets or backups, or changes who can log in.
#
# auditd starts this (/etc/audit/plugins.d/splaro-watch.conf) and feeds every
# audit record on stdin. The rules (/etc/audit/rules.d/90-splaro.rules) tag:
#   splaro-secret  read of .env, /root/.splaro-mirrors, /var/backups/splaro
#   splaro-tamper  write to authorized_keys, sshd config, audit config, /opt/splaro
#
# Expected readers are not reported:
#   - cron jobs (backup, watchdog, …)          session opened by /usr/sbin/cron
#   - GitHub deploys through the deploy gate   session listed in $GATE_SESSIONS
#   - the app itself (node) and other daemons  no login session, known binary
# Anything else — an SSH session (the owner's too), or an unknown program with
# no login — is reported: ONE message per session per 30 min (the first file
# it touched); everything after that goes to the log only.
#
# Limits, said plainly: this is a tripwire, not a lock. Root can stop auditd or
# remove these rules; doing so is itself reported (rule removal, and the
# watchdog alerts when auditd is not running), but root can read a file first.
set -u
umask 077
export LC_ALL=C
HOST="$(hostname)"
LOG=/var/log/splaro/file-watch.log
TG_ENV=/etc/splaro/telegram.env          # bot token + chat only, not watched
GATE_SESSIONS=/var/lib/splaro/gate-sessions
SELF=$$
UNSET=4294967295
QUIET_S=1800
MAX_PER_HOUR=6

TOK="" CHAT=""
if [ -r "$TG_ENV" ]; then
  # Builtin read: no child process, so loading this never trips a rule.
  while IFS='=' read -r k v; do
    v="${v%\"}"; v="${v#\"}"
    case "$k" in
      TELEGRAM_BOT_TOKEN) TOK="$v" ;;
      TELEGRAM_ADMIN_CHAT_ID) CHAT="$v" ;;
      TELEGRAM_ADMIN_USER_ID) [ -n "$CHAT" ] || CHAT="$v" ;;
    esac
  done < "$TG_ENV"
fi

log() { echo "[file-watch $(date '+%F %T')] $*" >> "$LOG"; }
send() {
  log "ALERT ${1//$'\n'/ | }"
  [ -n "$TOK" ] && [ -n "$CHAT" ] || return 0
  ( curl -s -m 15 -o /dev/null "https://api.telegram.org/bot${TOK}/sendMessage" \
      --data-urlencode "chat_id=${CHAT}" --data-urlencode "text=$1" & ) >/dev/null 2>&1
}

# field NAME RECORD → value of NAME=… (quotes stripped); empty when absent.
field() {
  local re="(^|[ ])$1=(\"[^\"]*\"|[^ ]*)"
  [[ $2 =~ $re ]] || { printf ''; return; }
  local v="${BASH_REMATCH[2]}"
  v="${v#\"}"; v="${v%\"}"
  printf '%s' "$v"
}

declare -A SES_FROM=() SES_OPENER=() SEEN=()
declare -A EV_SYS=() EV_CWD=() EV_PATH=()
hour_start=$(date +%s) sent_this_hour=0 suppressed=0

gate_session() {
  [ -f "$GATE_SESSIONS" ] && grep -qx "$1" "$GATE_SESSIONS"
}

# Programs that may read the watched files with no login session (daemons).
daemon_ok() {
  case "${1##*/}" in
    node|nginx|sshd|postgres|auditd|systemd|logrotate) return 0 ;;
  esac
  return 1
}

report() {
  local id="$1" sys="${EV_SYS[$1]}" key ses auid pid ppid exe comm uid file from now sig
  key="$(field key "$sys")"; ses="$(field ses "$sys")"; auid="$(field auid "$sys")"
  pid="$(field pid "$sys")"; ppid="$(field ppid "$sys")"; uid="$(field uid "$sys")"
  exe="$(field exe "$sys")"; comm="$(field comm "$sys")"
  file="${EV_PATH[$id]:-?}"
  case "$file" in ""|"?"|"(null)") file="${EV_CWD[$id]:-?}" ;; esac
  [[ $file == /* ]] || file="${EV_CWD[$id]:-}/${file}"
  unset 'EV_SYS[$id]' 'EV_CWD[$id]' 'EV_PATH[$id]'

  [ "$pid" = "$SELF" ] || [ "$ppid" = "$SELF" ] && return 0
  from="${SES_FROM[$ses]:-}"
  [ "$from" = cron ] && return 0
  gate_session "$ses" && return 0
  if [ "$auid" = "$UNSET" ] || [ "$ses" = "$UNSET" ]; then
    daemon_ok "$exe" && return 0
    from="no login (a service or an exploited process)"
  fi
  [ -n "$from" ] || from="session $ses (opened before the watch started)"

  now=$(date +%s)
  # One alert per session (or per program, for activity with no login).
  sig="$ses|$key"; [ "$ses" = "$UNSET" ] && sig="$exe|$key"
  if [ $((now - ${SEEN[$sig]:-0})) -lt $QUIET_S ]; then
    log "same session: $comm $file"; return 0
  fi
  SEEN[$sig]=$now
  if [ $((now - hour_start)) -ge 3600 ]; then
    [ "$suppressed" -gt 0 ] && send "👁 SPLARO $HOST: $suppressed more file-watch alerts were held back last hour — see $LOG"
    hour_start=$now sent_this_hour=0 suppressed=0
  fi
  if [ "$sent_this_hour" -ge "$MAX_PER_HOUR" ]; then
    suppressed=$((suppressed + 1)); log "held $sig"; return 0
  fi
  sent_this_hour=$((sent_this_hour + 1))

  local what="read"; [ "$key" = splaro-tamper ] && what="changed"
  send "👁 SPLARO $HOST: protected file ${what}
file: $file (more in this session go to $LOG)
by: $comm ($exe) pid $pid uid $uid
from: $from
time: $(date '+%F %T %Z')
If this was not you or a deploy, act now: rotate secrets, check authorized_keys."
}

log "started (pid $SELF)"
while IFS= read -r rec; do
  rec="${rec//$'\x1d'/ }"          # enriched format: drop the field separator
  [[ $rec =~ ^type=([A-Z_]+)\ msg=audit\(([0-9.]+:[0-9]+)\) ]] || continue
  type="${BASH_REMATCH[1]}" id="${BASH_REMATCH[2]}"
  case "$type" in
    USER_START)
      # The first opener (cron / sshd) names the session. sudo inside a cron
      # job opens and closes its own PAM session with the same ses id — it
      # must neither rename the session nor end it.
      s="$(field ses "$rec")"; e="$(field exe "$rec")"
      if [ -n "$s" ] && [ -z "${SES_OPENER[$s]:-}" ]; then
        SES_OPENER[$s]="${e##*/}"
        if [ "${e##*/}" = cron ]; then SES_FROM[$s]=cron
        else SES_FROM[$s]="${e##*/} login from $(field addr "$rec") ($(field acct "$rec"))"; fi
      fi
      ;;
    USER_END)
      s="$(field ses "$rec")"; e="$(field exe "$rec")"
      if [ -n "$s" ] && [ "${SES_OPENER[$s]:-}" = "${e##*/}" ]; then
        unset 'SES_FROM[$s]' 'SES_OPENER[$s]'
      fi
      ;;
    SYSCALL)
      [[ $rec == *'key="splaro-'* ]] && EV_SYS[$id]="$rec"
      ;;
    CWD)
      [ -n "${EV_SYS[$id]:-}" ] && EV_CWD[$id]="$(field cwd "$rec")"
      ;;
    PATH)
      if [ -n "${EV_SYS[$id]:-}" ] && [ "$(field nametype "$rec")" != PARENT ]; then
        EV_PATH[$id]="$(field name "$rec")"
      fi
      ;;
    PROCTITLE|EOE)
      [ -n "${EV_SYS[$id]:-}" ] && report "$id"
      ;;
    CONFIG_CHANGE)
      if [[ $rec == *op=remove_rule* && $rec == *splaro-* ]] || [[ $rec == *audit_enabled=0* ]]; then
        s="$(field ses "$rec")"; a="$(field auid "$rec")"
        # auditd reloading its own rules at start (no login) and deploys
        # reinstalling them are expected; a person doing it is not.
        [ "$a" = "$UNSET" ] && continue
        gate_session "$s" && continue
        now=$(date +%s)
        [ $((now - ${SEEN[config|$s]:-0})) -lt $QUIET_S ] && continue
        SEEN[config|$s]=$now
        send "🚨 SPLARO $HOST: audit watch rules removed or audit switched off
from: ${SES_FROM[$s]:-session $s} (auid $a)
time: $(date '+%F %T %Z')
Someone with root is turning the tripwire off."
      fi
      ;;
  esac
done
log "stdin closed — auditd stopped or restarted"
