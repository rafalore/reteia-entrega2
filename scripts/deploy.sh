#!/usr/bin/env bash
# scripts/deploy.sh — Deploy seguro del sitio web a un servidor remoto vía rsync + SSH key.
#
# Uso:
#   export DEPLOY_SSH_KEY=/ruta/a/llave.pem
#   export DEPLOY_SSH_HOST=usuario@host
#   # Opcional:
#   # export DEPLOY_SSH_OPTS_EXTRA="-o StrictHostKeyChecking=no"
#   # export AR_DOMAIN="example.com"           # default: comway.com.ar
#   # export PY_DOMAIN="secundario.example.com" # default: comway.com.py
#   # export DEPLOY_SOURCE_AR="dist-final-ar/"
#   # export DEPLOY_TARGET_AR="public_html/"
#   # export DEPLOY_VERIFY_URL_AR="https://example.com/"
#   # export DEPLOY_SOURCE_PY="dist-final-py/"
#   # export DEPLOY_TARGET_PY="public_html/secundario/"
#   # export DEPLOY_VERIFY_URL_PY="https://secundario.example.com/"
#   # AI-First assistant (CW-146): el flag es build-time, así que se exporta ANTES de correr este script:
#   # export PUBLIC_ASSISTANT_ENABLED=1
#   # export PUBLIC_ASSISTANT_API_URL="https://assistant.comway.com.ar:27443"
#   ./scripts/deploy.sh

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# -----------------------------------------------------------------------------
# Validar variables requeridas
# -----------------------------------------------------------------------------
if [[ -z "${DEPLOY_SSH_KEY:-}" ]]; then
  echo "[error] Falta DEPLOY_SSH_KEY. Ejemplo: /home/usuario/.ssh/id_rsa" >&2
  exit 1
fi

if [[ -z "${DEPLOY_SSH_HOST:-}" ]]; then
  echo "[error] Falta DEPLOY_SSH_HOST. Ejemplo: usuario@host.com" >&2
  exit 1
fi

if [[ ! -f "$DEPLOY_SSH_KEY" ]]; then
  echo "[error] No existe la clave SSH: $DEPLOY_SSH_KEY" >&2
  exit 1
fi

# -----------------------------------------------------------------------------
# Configuración con defaults
# -----------------------------------------------------------------------------
SSH_OPTS="-i ${DEPLOY_SSH_KEY} -o IdentitiesOnly=yes"
if [[ -n "${DEPLOY_SSH_OPTS_EXTRA:-}" ]]; then
  SSH_OPTS="${SSH_OPTS} ${DEPLOY_SSH_OPTS_EXTRA}"
fi

SOURCE_AR="${DEPLOY_SOURCE_AR:-dist-final-ar/}"
TARGET_AR="${DEPLOY_TARGET_AR:-public_html/}"
SOURCE_PY="${DEPLOY_SOURCE_PY:-dist-final-py/}"
TARGET_PY="${DEPLOY_TARGET_PY:-public_html/comway.com.py/}"

# Dominios para restructure-urls.py
export AR_DOMAIN="${AR_DOMAIN:-comway.com.ar}"
export PY_DOMAIN="${PY_DOMAIN:-comway.com.py}"

# -----------------------------------------------------------------------------
# Build
# -----------------------------------------------------------------------------
# CW-146: PUBLIC_ASSISTANT_ENABLED / PUBLIC_ASSISTANT_API_URL son build-time.
# Se heredan del entorno al `bun run build` de abajo; sin ellas el build sale
# con el AI-First widget completamente fuera (OFF por default).
if [[ -n "${PUBLIC_ASSISTANT_ENABLED:-}" || -n "${PUBLIC_ASSISTANT_API_URL:-}" ]]; then
  echo "=== AI-First assistant (build-time) ==="
  echo "  PUBLIC_ASSISTANT_ENABLED=${PUBLIC_ASSISTANT_ENABLED:-<unset>}"
  echo "  PUBLIC_ASSISTANT_API_URL=${PUBLIC_ASSISTANT_API_URL:-<unset>}"
fi

echo "=== Build AR ==="
bun run build
python3 scripts/restructure-urls.py

# CW-147: sanity check del bundle AI-First cuando el flag build-time está ON.
if [[ "${PUBLIC_ASSISTANT_ENABLED:-}" =~ ^(1|true|yes|on)$ ]]; then
  if [[ -z "${PUBLIC_ASSISTANT_API_URL:-}" ]]; then
    echo "[warn] PUBLIC_ASSISTANT_ENABLED=ON pero PUBLIC_ASSISTANT_API_URL vacía:" >&2
    echo "       el widget llamará same-origin (válido solo si un reverse proxy" >&2
    echo "       del sitio enruta /health, /api/chat y /api/leads al servicio)." >&2
  fi
  if grep -rql 'data-assistant-url' dist/ 2>/dev/null; then
    echo "  ✓ widget AI-First presente en dist/ (data-assistant-url encontrado)"
  else
    echo "[error] PUBLIC_ASSISTANT_ENABLED=ON pero el widget no aparece en dist/." >&2
    echo "        Bundle inconsistente — abortando deploy." >&2
    exit 1
  fi
fi

# -----------------------------------------------------------------------------
# Deploy AR
# -----------------------------------------------------------------------------
if [[ -d "$SOURCE_AR" ]]; then
  echo "=== Deploy AR a ${TARGET_AR} ==="
  rsync -e "ssh ${SSH_OPTS}" -av \
    --exclude='.env' \
    "${SOURCE_AR}" \
    "${DEPLOY_SSH_HOST}:${TARGET_AR}"
else
  echo "[warn] No existe ${SOURCE_AR}; se omite deploy AR."
fi

# -----------------------------------------------------------------------------
# Deploy PY
# -----------------------------------------------------------------------------
if [[ -d "$SOURCE_PY" ]]; then
  echo "=== Deploy PY a ${TARGET_PY} ==="
  rsync -e "ssh ${SSH_OPTS}" -av \
    --exclude='.env' \
    "${SOURCE_PY}" \
    "${DEPLOY_SSH_HOST}:${TARGET_PY}"
else
  echo "[warn] No existe ${SOURCE_PY}; se omite deploy PY."
fi

# -----------------------------------------------------------------------------
# Verificación
# -----------------------------------------------------------------------------
echo "=== Verificación rápida ==="
for var in DEPLOY_VERIFY_URL_AR DEPLOY_VERIFY_URL_PY; do
  url="${!var:-}"
  if [[ -n "$url" ]]; then
    code=$(curl -s -o /dev/null -w "%{http_code}" "$url" || echo "000")
    echo "  $url → HTTP $code"
  fi
done

# -----------------------------------------------------------------------------
# IndexNow — avisar a Bing/Yandex que el contenido se actualizó.
# Best-effort: un fallo de la API nunca aborta el deploy.
# -----------------------------------------------------------------------------
INDEXNOW_KEY_FILE=$(ls dist-final-ar/*.txt 2>/dev/null | grep -E '/[0-9a-f]{32}\.txt$' | head -1 || true)
if [[ -n "$INDEXNOW_KEY_FILE" ]]; then
  INDEXNOW_KEY=$(basename "$INDEXNOW_KEY_FILE" .txt)
  for domain in "$AR_DOMAIN" "$PY_DOMAIN"; do
    code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 15 \
      "https://api.indexnow.org/indexnow?url=https://${domain}/&key=${INDEXNOW_KEY}" || echo "000")
    echo "  IndexNow ping $domain → HTTP $code"
  done
else
  echo "[warn] Key IndexNow no encontrada en dist-final-ar/; se omite el ping."
fi

echo "=== Deploy finalizado ==="
