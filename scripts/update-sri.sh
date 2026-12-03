#!/usr/bin/env bash
# update-sri.sh — Regenera el hash SRI (SHA-384) del script de Cloudflare Turnstile
# y lo inyecta en todos los .astro que cargan https://challenges.cloudflare.com/turnstile/v0/api.js
#
# Uso:   bash scripts/update-sri.sh
# Idempotente: si re-ejecutás, sobreescribe el integrity= existente.
#
# Por qué: Cloudflare rota el bundle del API.js cada cierto tiempo, así que hay que
# regenerar el hash mensualmente (o ante cualquier fallo de carga del widget).

set -euo pipefail

URL="https://challenges.cloudflare.com/turnstile/v0/api.js"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo ">>> Bajando $URL ..."
TMP="$(mktemp)"
# -L: seguir redirects (CF a veces redirige a /turnstile/v0/g/<rev>/api.js)
curl -sfL --max-time 20 "$URL" -o "$TMP"
SIZE=$(wc -c < "$TMP")
if [ "$SIZE" -lt 1000 ]; then
  echo "ERROR: descarga sospechosamente chica ($SIZE bytes). Abortando." >&2
  rm -f "$TMP"
  exit 1
fi

HASH="sha384-$(openssl dgst -sha384 -binary "$TMP" | openssl base64 -A)"
rm -f "$TMP"
echo ">>> Hash calculado: $HASH"

# Reemplazar/insertar el atributo integrity= en todos los .astro que cargan Turnstile.
# - Si ya tiene integrity=, lo sobreescribe.
# - Si no tiene, lo agrega antes del crossorigin="anonymous".
FILES=$(grep -rlE "challenges\.cloudflare\.com/turnstile/v0/api\.js" "$ROOT/src" 2>/dev/null || true)

if [ -z "$FILES" ]; then
  echo "WARN: no se encontraron .astro con el script de Turnstile en $ROOT/src" >&2
  exit 0
fi

for f in $FILES; do
  echo ">>> Patcheando $f"
  # Caso 1: ya tiene integrity="..."  → reemplazar valor
  if grep -q 'integrity="sha384-' "$f"; then
    # Usa | como separador para evitar conflictos con / en el hash
    sed -i -E "s|integrity=\"sha384-[^\"]*\"|integrity=\"$HASH\"|g" "$f"
  else
    # Caso 2: no tiene integrity → insertarlo antes de crossorigin="anonymous"
    sed -i -E "s|(<script[^>]*src=\"https://challenges\\.cloudflare\\.com/turnstile/v0/api\\.js\")([^>]*crossorigin=\"anonymous\")|\\1 integrity=\"$HASH\"\\2|g" "$f"
  fi
done

echo ">>> Listo. No olvides 'bun run build' para regenerar dist/."
