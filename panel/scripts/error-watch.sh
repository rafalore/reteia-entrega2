#!/usr/bin/env bash
# error-watch.sh — print NEW panel errors since the previous run.
# Source: journald (comway-panel.service) + nginx error log. Used by the
# Kimi session cron so errors surface without the user reporting them.
# Exit 0 always; empty output (except the marker) means "nothing new".
set -uo pipefail

STATE=/home/claude/comway-FINAL/panel/database/ops/error-watch.state
export XDG_RUNTIME_DIR=/run/user/$(id -u)

if [ -f "$STATE" ]; then
  SINCE=$(cat "$STATE")
else
  SINCE="15 minutes ago"
fi
date -Is > "$STATE"

OUT=$(journalctl --user -u comway-panel.service --since="$SINCE" --no-pager -q 2>/dev/null \
  | grep -Ei 'error|exception|traceback|failed|\[ERR' \
  | grep -Ev 'error-watch|Health OK|/health' \
  | grep -Ev 'onnxruntime|pthread_setaffinity_np|telemetry device ID' \
  | tail -40)

NGINX=$(find /var/log/nginx -maxdepth 1 -name 'error.log' -mmin -12 2>/dev/null | head -1)
if [ -n "$NGINX" ]; then
  NOUT=$(tail -n 30 "$NGINX" | grep -Ei 'error|upstream|refused|timeout' | tail -10)
  [ -n "$NOUT" ] && OUT="$OUT
[nginx] $NOUT"
fi

if [ -n "${OUT// }" ]; then
  echo "NEW_ERRORS_SINCE=$SINCE"
  echo "$OUT"
else
  echo "NO_NEW_ERRORS"
fi
