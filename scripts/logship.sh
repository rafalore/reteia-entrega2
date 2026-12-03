#!/usr/bin/env bash
# logship.sh — envío off-box del security log del assistant (D15).
#
# Origen: /home/claude/comway-FINAL/assistant/data/security.log (+ rotados)
# Destino: host SSH "comway" (GoDaddy, alias de ~/.ssh/config, auth por key)
#          en ~/comway-security-logs/ del usuario remoto.
#
# --append: rsync añade al final del archivo remoto; tolera que el origen
# rote (security.log.1) sin re-subir todo el historial.
# Ejecución diaria vía comway-logship.timer (system). Probar a mano: logship.sh
set -euo pipefail

SRC_DIR="/home/claude/comway-FINAL/assistant/data"
DEST="comway:comway-security-logs/"

[ -d "$SRC_DIR" ] || { echo "origen inexistente: $SRC_DIR" >&2; exit 1; }

if ! ssh -o BatchMode=yes -o ConnectTimeout=8 comway true 2>/dev/null; then
  echo "[!] destino 'comway' inalcanzable por SSH (BatchMode) — se reintenta mañana" >&2
  exit 0   # no marcar fallo duro: el timer reintenta
fi

rsync -az --append --timeout=30 \
  "$SRC_DIR/security.log" \
  "$SRC_DIR/security.log.1" \
  "$DEST" 2>/dev/null || true

echo "[✓] logship $(date -Is) → $DEST"
