#!/usr/bin/env bash
# canary-check.sh (D18) — detector de toques a canarios señuelo.
#
# Revisa los access logs de nginx (incluido el vhost honeypot 00-canary-default)
# en busca de requests a paths señuelo: /wp-login.php, /.env, /xmlrpc.php.
# Cada hit se anota en /var/log/canary-alert.log (este host NO tiene mail).
# Corre vía /etc/cron.d/comway-canary cada 15 minutos, como root.
set -u

LOG_DIR="/var/log/nginx"
ALERT_LOG="/var/log/canary-alert.log"
STATE="/var/lib/comway-canary.state"
PATTERNS='wp-login\.php|/\.env|xmlrpc\.php'

# estado: offset de bytes ya procesados por archivo (tolerante a rotación:
# si el archivo se encogió —rotado—, se re-lee desde 0)
[ -f "$STATE" ] || : > "$STATE"
tmp_state="$(mktemp)"
: > "$tmp_state"

for f in "$LOG_DIR"/access.log "$LOG_DIR"/canary-access.log; do
  [ -f "$f" ] || continue
  prev=$(awk -v file="$f" '$1==file {print $2}' "$STATE" 2>/dev/null | tail -1)
  prev=${prev:-0}
  size=$(stat -c %s "$f")
  [ "$prev" -gt "$size" ] && prev=0
  if [ "$size" -gt "$prev" ]; then
    # nuevas líneas desde offset
    tail -c +$((prev + 1)) "$f" 2>/dev/null | grep -E "$PATTERNS" | while read -r line; do
      echo "$(date -Is) [$(basename "$f")] $line" >> "$ALERT_LOG"
    done
  fi
  echo "$f $size" >> "$tmp_state"
done

mv "$tmp_state" "$STATE"
chmod 600 "$STATE" 2>/dev/null || true
