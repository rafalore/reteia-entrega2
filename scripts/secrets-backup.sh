#!/usr/bin/env bash
# secrets-backup.sh — empaqueta secretos críticos en tar y los cifra con age
# (D16), para recovery off-box. NO altera los .env en producción.
#
# Incluye: .env de assistant/ y panel/ + /etc/nginx/sites-enabled.
# Salida:   /home/claude/backups/secrets/secrets-<fecha>.age (mode 600)
# Clave:    /home/claude/.config/sops/age.txt (age; sops disponible en
#           /usr/local/bin para gestión futura de archivos .yaml/.env)
#
# Uso: secrets-backup.sh
set -euo pipefail

BASE="/home/claude/comway-FINAL"
OUT_DIR="/home/claude/backups/secrets"
KEY="/home/claude/.config/sops/age.txt"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$OUT_DIR/secrets-$STAMP.age"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$OUT_DIR"
[ -f "$KEY" ] || { echo "falta clave age: $KEY" >&2; exit 1; }

mkdir -p "$TMP/secrets"
cp -a "$BASE/assistant/.env" "$TMP/secrets/assistant.env"
cp -a "$BASE/panel/.env" "$TMP/secrets/panel.env"
sudo -n cp -a /etc/nginx/sites-enabled "$TMP/secrets/nginx-sites-enabled" 2>/dev/null \
  || cp -a "$BASE/panel/nginx" "$TMP/secrets/nginx-sites-enabled" 2>/dev/null || true
sudo -n chown -R "$(id -u):$(id -g)" "$TMP/secrets" 2>/dev/null || true

tar -C "$TMP" -czf "$TMP/secrets.tar.gz" secrets
age -r "$(cat "$KEY.pub" 2>/dev/null || grep -o 'age1[a-z0-9]*' "$KEY" | head -1)" \
    -o "$OUT" "$TMP/secrets.tar.gz"
chmod 600 "$OUT"

# rotación: conservar los últimos 10
ls -1t "$OUT_DIR"/secrets-*.age 2>/dev/null | tail -n +11 | xargs -r rm -f

echo "[✓] secreto cifrado en: $OUT"
echo "    (mode $(stat -c %a "$OUT")); clave privada en $KEY — guardarla off-box)"
