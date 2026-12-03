#!/usr/bin/env bash
# backup-restic.sh — backup diario (D14): DBs SQLite en caliente + .env +
# units systemd + /etc/nginx → repo restic local /var/lib/comway-backups.
#
# Uso:
#   backup-restic.sh           # backup
#   backup-restic.sh --check   # backup + `restic check`
#
# TODO(owner): mover/mirror del repo a destino REMOTO append-only (S3/sftp/
# segundo host). Hoy el repo es LOCAL: protege contra borrado accidental y
# corrupción, NO contra pérdida del disco del LXC.
set -euo pipefail

REPO="/var/lib/comway-backups"
PASS_FILE="/root/restic-password"
BASE="/home/claude/comway-FINAL"
SNAP_DIR="$(mktemp -d /tmp/comway-dbsnap.XXXXXX)"
trap 'rm -rf "$SNAP_DIR"' EXIT

export RESTIC_REPOSITORY="$REPO"
export RESTIC_PASSWORD_FILE="$PASS_FILE"

# --- init idempotente del repo -------------------------------------------
if [ ! -f "$PASS_FILE" ]; then
  (umask 077; openssl rand -base64 32 > "$PASS_FILE")
  chmod 600 "$PASS_FILE"
  echo "[i] password generado en $PASS_FILE (mode 600) — NO se imprime"
fi
if ! restic cat config >/dev/null 2>&1; then
  restic init --repository-version 2 >/dev/null
  echo "[i] repo restic inicializado en $REPO"
fi

# --- snapshots SQLite en caliente ----------------------------------------
mkdir -p "$SNAP_DIR"
declare -A DBS=(
  [assistant.db]="$BASE/assistant/database/assistant.db"
  [assistant_pages.db]="$BASE/assistant/database/assistant_pages.db"
  [panel.db]="$BASE/panel/database/panel.db"
)
for name in "${!DBS[@]}"; do
  src="${DBS[$name]}"
  [ -f "$src" ] || { echo "[!] omitida (no existe): $src"; continue; }
  # .backup hace checkpoint del WAL y copia consistente sin frenar el servicio
  sqlite3 "$src" ".backup '$SNAP_DIR/$name'"
  echo "[✓] snapshot: $name"
done

# --- backup ---------------------------------------------------------------
restic backup \
  --tag "comway-daily" \
  "$SNAP_DIR" \
  "$BASE/assistant/.env" \
  "$BASE/panel/.env" \
  /etc/systemd/system/comway-assistant.service \
  /etc/systemd/system/comway-assistant.service.d \
  /home/claude/.config/systemd/user/comway-panel.service \
  /home/claude/.config/systemd/user/comway-panel.service.d \
  /home/claude/.config/systemd/user/comway-watchdog.service \
  /etc/nginx \
  2>&1 | tail -5

if [ "${1:-}" = "--check" ]; then
  echo "== restic check =="
  restic check
fi

# --- retención (conservativa) ---------------------------------------------
restic forget --tag comway-daily --keep-daily 14 --keep-weekly 4 --keep-monthly 3 --prune 2>&1 | tail -3
echo "[✓] backup-restic terminado $(date -Is)"
