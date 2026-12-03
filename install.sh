#!/usr/bin/env bash
# install.sh — Instalación completa de Reteia (Comway Web + Panel IA).
# Uso:
#   ./install.sh                                    (dentro del repo clonado)
#   curl -fsSL .../install.sh | bash                (one-liner remoto)
#
# Variables de entorno útiles:
#   REPO_URL=https://github.com/rafalore/comway-final-website.git
#   INSTALL_DIR=/opt/comway-FINAL
#   CREATE_ADMIN_USERNAME=admin
#   CREATE_ADMIN_PASSWORD='Segura1234!'
#   PANEL_URL=https://reteia.comway.com.ar
#   OLLAMA_URL=http://192.168.200.2:11435
#   OLLAMA_API_KEY=...
#   OPENROUTER_API_KEY=...
#   SKIP_NGINX=1
#   SKIP_CERTBOT=1
#   SKIP_SYSTEMD=1   (no user units; auto when system unit reteia-panel exists)
#
# El script es idempotente: puede correrse varias veces sin romper nada.

set -euo pipefail

# -----------------------------------------------------------------------------
# Configuración
# -----------------------------------------------------------------------------
REPO_URL="${REPO_URL:-https://github.com/rafalore/comway-final-website.git}"
DEFAULT_INSTALL_DIR="${HOME}/comway-FINAL"
INSTALL_DIR="${INSTALL_DIR:-$DEFAULT_INSTALL_DIR}"

ROOT_DIR=""
PANEL_DIR=""

# Si el script se corre fuera del repo, clonar primero.
if [[ -f "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/panel/package.json" ]]; then
  ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
else
  if [[ ! -d "$INSTALL_DIR" ]]; then
    echo "[install] Clonando repositorio desde ${REPO_URL}..."
    git clone "$REPO_URL" "$INSTALL_DIR"
  else
    echo "[install] Actualizando repositorio existente en ${INSTALL_DIR}..."
    cd "$INSTALL_DIR"
    git pull --ff-only || true
  fi
  ROOT_DIR="$INSTALL_DIR"
fi
PANEL_DIR="${ROOT_DIR}/panel"

cd "$ROOT_DIR"

# Colores
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()  { echo -e "${BLUE}[install]${NC} $*"; }
ok()   { echo -e "${GREEN}[ok]${NC} $*"; }
warn() { echo -e "${YELLOW}[warn]${NC} $*"; }
err()  { echo -e "${RED}[error]${NC} $*" >&2; }

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------
command_exists() {
  command -v "$1" >/dev/null 2>&1
}

install_system_deps() {
  if command_exists apt-get; then
    log "Instalando dependencias del sistema con apt..."
    sudo apt-get update
    sudo apt-get install -y git nodejs npm ffmpeg openssl curl sqlite3 nginx certbot python3-certbot-nginx
  elif command_exists dnf; then
    log "Instalando dependencias del sistema con dnf..."
    sudo dnf install -y git nodejs npm ffmpeg openssl curl sqlite3 nginx certbot python3-certbot-nginx
  elif command_exists yum; then
    log "Instalando dependencias del sistema con yum..."
    sudo yum install -y git nodejs npm ffmpeg openssl curl sqlite3 nginx certbot python3-certbot-nginx
  else
    warn "No se detectó apt/dnf/yum. Instalá manualmente: git nodejs npm ffmpeg openssl curl sqlite3 nginx certbot."
  fi
}

install_bun() {
  if ! command_exists bun; then
    log "Instalando Bun..."
    curl -fsSL https://bun.sh/install | bash
    export PATH="${HOME}/.bun/bin:${PATH}"
  fi
  ok "Bun $(bun --version) disponible."
}

# -----------------------------------------------------------------------------
# 0. Dependencias del sistema
# -----------------------------------------------------------------------------
log "Verificando e instalando dependencias del sistema..."
install_system_deps
install_bun

require_command() {
  local cmd="$1"
  if ! command_exists "$cmd"; then
    err "Falta '${cmd}'. Revisá la instalación de dependencias del sistema."
    exit 1
  fi
}

require_command "git"
require_command "node"
require_command "npm"
require_command "bun"
require_command "openssl"
require_command "sqlite3"

NODE_VERSION="$(node --version | sed 's/v//')"
MIN_NODE="22.12.0"
if [[ "$(printf '%s\n' "$MIN_NODE" "$NODE_VERSION" | sort -V | head -n1)" != "$MIN_NODE" ]]; then
  err "Node.js ${NODE_VERSION} detectado. Se requiere >= ${MIN_NODE}."
  exit 1
fi
ok "Node.js ${NODE_VERSION} OK, Bun $(bun --version) OK."

if ! command_exists ffmpeg || ! command_exists ffprobe; then
  warn "ffmpeg o ffprobe no están instalados. La post-producción de video/audio no funcionará."
fi

# -----------------------------------------------------------------------------
# 1. Instalar dependencias del sitio web
# -----------------------------------------------------------------------------
log "Instalando dependencias del sitio web..."
cd "$ROOT_DIR"
if [[ -d "node_modules" ]]; then
  warn "node_modules ya existe; se ejecuta 'bun install' para actualizar."
fi
bun install
ok "Dependencias del sitio web instaladas."

# -----------------------------------------------------------------------------
# 2. Configurar .env root (sitio web)
# -----------------------------------------------------------------------------
if [[ ! -f "${ROOT_DIR}/.env" ]]; then
  log "Creando .env root desde .env.example..."
  cp "${ROOT_DIR}/.env.example" "${ROOT_DIR}/.env"
  warn "Revisá y completá ${ROOT_DIR}/.env con tus credenciales (SMTP, Turnstile, IPInfo, etc.)."
else
  warn "${ROOT_DIR}/.env ya existe. No se sobreescribe."
fi

# -----------------------------------------------------------------------------
# 3. Instalar dependencias del panel
# -----------------------------------------------------------------------------
log "Instalando dependencias del panel..."
cd "$PANEL_DIR"
if [[ -d "node_modules" ]]; then
  warn "panel/node_modules ya existe; se ejecuta 'bun install' para actualizar."
fi
bun install
ok "Dependencias del panel instaladas."

# -----------------------------------------------------------------------------
# 4. Configurar panel/.env
# -----------------------------------------------------------------------------
if [[ ! -f "${PANEL_DIR}/.env" ]]; then
  log "Creando panel/.env desde .env.example..."
  cp "${PANEL_DIR}/.env.example" "${PANEL_DIR}/.env"

  # Generar secrets automáticamente
  SESSION_SECRET="$(openssl rand -hex 32)"
  ENCRYPTION_KEY="$(openssl rand -hex 32)"
  WATCHDOG_TOKEN="$(openssl rand -hex 32)"
  MCP_API_KEY="$(openssl rand -hex 32)"

  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=${SESSION_SECRET}|" "${PANEL_DIR}/.env"
  sed -i "s|^PANEL_ENCRYPTION_KEY=.*|PANEL_ENCRYPTION_KEY=${ENCRYPTION_KEY}|" "${PANEL_DIR}/.env"
  sed -i "s|^WATCHDOG_TOKEN=.*|WATCHDOG_TOKEN=${WATCHDOG_TOKEN}|" "${PANEL_DIR}/.env"
  sed -i "s|^MCP_API_KEY=.*|MCP_API_KEY=${MCP_API_KEY}|" "${PANEL_DIR}/.env"
  ok "Secrets de seguridad generados automáticamente."

  # Aplicar variables de entorno si están definidas
  if [[ -n "${PANEL_URL:-}" ]]; then
    sed -i "s|^PANEL_URL=.*|PANEL_URL=${PANEL_URL}|" "${PANEL_DIR}/.env"
  fi
  if [[ -n "${OLLAMA_URL:-}" ]]; then
    sed -i "s|^OLLAMA_URL=.*|OLLAMA_URL=${OLLAMA_URL}|" "${PANEL_DIR}/.env"
  fi
  if [[ -n "${OLLAMA_API_KEY:-}" ]]; then
    sed -i "s|^OLLAMA_API_KEY=.*|OLLAMA_API_KEY=${OLLAMA_API_KEY}|" "${PANEL_DIR}/.env"
  fi
  if [[ -n "${OPENROUTER_API_KEY:-}" ]]; then
    sed -i "s|^OPENROUTER_API_KEY=.*|OPENROUTER_API_KEY=${OPENROUTER_API_KEY}|" "${PANEL_DIR}/.env"
  fi

  warn "Revisá y completá ${PANEL_DIR}/.env con PANEL_URL, credenciales de redes sociales/LLMs y DEPLOY_* si corresponde."
else
  warn "${PANEL_DIR}/.env ya existe. No se sobreescribe."
fi

# -----------------------------------------------------------------------------
# 5. Ejecutar migraciones
# -----------------------------------------------------------------------------
log "Ejecutando migraciones de base de datos..."
cd "$PANEL_DIR"
bun run migrate
ok "Migraciones completadas."

# -----------------------------------------------------------------------------
# 6. Crear usuario administrador
# -----------------------------------------------------------------------------
log "Creando usuario administrador..."
if [[ -n "${CREATE_ADMIN_USERNAME:-}" ]] && [[ -n "${CREATE_ADMIN_PASSWORD:-}" ]]; then
  bun run create-admin "$CREATE_ADMIN_USERNAME" "$CREATE_ADMIN_PASSWORD"
else
  bun run create-admin
fi
ok "Usuario administrador creado."

# -----------------------------------------------------------------------------
# 7. Build del sitio web
# -----------------------------------------------------------------------------
log "Compilando sitio web..."
cd "$ROOT_DIR"
bun run build
ok "Sitio web compilado en ${ROOT_DIR}/dist/"

# -----------------------------------------------------------------------------
# 8. Build del panel
# -----------------------------------------------------------------------------
log "Compilando panel para producción..."
cd "$PANEL_DIR"
bun run build
ok "Panel compilado en ${PANEL_DIR}/dist/"

# -----------------------------------------------------------------------------
# 9. Tests
# -----------------------------------------------------------------------------
log "Ejecutando tests del panel..."
cd "$PANEL_DIR"
bun test
ok "Tests completados."

# -----------------------------------------------------------------------------
# 10. Servicios systemd de usuario
# -----------------------------------------------------------------------------
if [[ -n "${SKIP_SYSTEMD:-}" ]]; then
  warn "SKIP_SYSTEMD=1: se omitió la instalación de servicios systemd de usuario."
elif command_exists systemctl && systemctl cat reteia-panel.service >/dev/null 2>&1; then
  # A system unit already serves the panel: user units would fight it for port 4322.
  warn "Existe la unidad de sistema reteia-panel: se omiten las unidades de usuario."
elif command_exists systemctl && systemctl --user status >/dev/null 2>&1; then
  log "Instalando/actualizando servicios systemd de usuario..."
  mkdir -p ~/.config/systemd/user/
  cp -f "${PANEL_DIR}/systemd/comway-panel.service" ~/.config/systemd/user/
  cp -f "${PANEL_DIR}/systemd/comway-watchdog.service" ~/.config/systemd/user/

  # Ajustar la ruta de trabajo al directorio real de instalación.
  sed -i "s|^WorkingDirectory=.*|WorkingDirectory=${PANEL_DIR}|" ~/.config/systemd/user/comway-panel.service
  sed -i "s|^WorkingDirectory=.*|WorkingDirectory=${PANEL_DIR}|" ~/.config/systemd/user/comway-watchdog.service
  sed -i "s|^ExecStart=.*|ExecStart=${HOME}/.bun/bin/bun run src/index.ts|" ~/.config/systemd/user/comway-panel.service
  sed -i "s|^ExecStart=.*|ExecStart=${HOME}/.bun/bin/bun run scripts/watchdog.ts|" ~/.config/systemd/user/comway-watchdog.service

  systemctl --user daemon-reload
  systemctl --user enable comway-panel.service
  systemctl --user enable comway-watchdog.service
  ok "Servicios systemd instalados."
else
  warn "systemd --user no está disponible. Se omitió la instalación de servicios."
fi

# -----------------------------------------------------------------------------
# 11. nginx + Let's Encrypt (opcional)
# -----------------------------------------------------------------------------
DOMAIN="${DOMAIN:-}"
if [[ -z "${SKIP_NGINX:-}" ]] && command_exists nginx; then
  if [[ -n "$DOMAIN" ]]; then
    log "Configurando nginx para ${DOMAIN}..."
    NGINX_CONF="/etc/nginx/sites-available/${DOMAIN}"
    sudo tee "$NGINX_CONF" > /dev/null <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name ${DOMAIN};

    ssl_certificate /etc/letsencrypt/live/${DOMAIN}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${DOMAIN}/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    location / {
        proxy_pass http://127.0.0.1:4322;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 86400;
        proxy_send_timeout 86400;
    }
}
EOF
    sudo mkdir -p /var/www/certbot
    sudo ln -sf "$NGINX_CONF" "/etc/nginx/sites-enabled/${DOMAIN}"
    sudo rm -f /etc/nginx/sites-enabled/default
    sudo nginx -t && sudo systemctl reload nginx
    ok "Configuración nginx creada."

    if [[ -z "${SKIP_CERTBOT:-}" ]] && command_exists certbot; then
      log "Obteniendo certificado Let's Encrypt para ${DOMAIN}..."
      sudo certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "${CERTBOT_EMAIL:-admin@${DOMAIN}}" || warn "certbot falló. Podés volver a intentar manualmente."
      ok "Certificado Let's Encrypt configurado."
    fi
  else
    warn "Variable DOMAIN no definida. Se omitió la configuración de nginx. Definila como: DOMAIN=reteia.comway.com.ar ./install.sh"
  fi
else
  warn "Se omitió la configuración de nginx."
fi

# -----------------------------------------------------------------------------
# 12. Resumen final
# -----------------------------------------------------------------------------
echo ""
echo "========================================"
echo -e "${GREEN}Instalación completada${NC}"
echo "========================================"
echo ""
echo "Ruta de instalación: ${ROOT_DIR}"
echo "Panel:               ${PANEL_DIR}"
echo ""
echo "Próximos pasos:"
echo ""
echo "1. Revisá y completá las variables de entorno:"
echo "   - ${ROOT_DIR}/.env       (sitio web: SMTP, Turnstile, IPInfo)"
echo "   - ${PANEL_DIR}/.env      (panel: redes, LLMs, deploy, Ollama)"
echo ""
echo "2. Iniciar servicios:"
echo "   systemctl --user start comway-panel.service"
echo "   systemctl --user start comway-watchdog.service"
echo ""
echo "3. Acceder al panel:"
echo "   http://localhost:4322/admin"
echo "   (o https://${DOMAIN:-tudominio.com}/admin si configuraste nginx)"
echo ""
echo "4. Logs en tiempo real:"
echo "   journalctl --user -u comway-panel.service -f"
echo ""
echo "5. Guías de configuración:"
echo "   - Índice:     ${PANEL_DIR}/docs/guides/INDEX.md"
echo "   - LinkedIn:   ${PANEL_DIR}/docs/guides/LINKEDIN_SETUP.md"
echo "   - LLM:        ${PANEL_DIR}/docs/guides/LLM_SETUP.md"
echo "   - Instalación:${PANEL_DIR}/docs/guides/INSTALLATION.md"
echo ""
