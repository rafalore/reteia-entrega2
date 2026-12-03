#!/usr/bin/env bash
set -euo pipefail

# Instalador portable del panel IA.
# Uso:
#   cd /ruta/del/proyecto/panel
#   ./install.sh
#
# El script detecta el directorio actual, no depende de rutas fijas.
# Es idempotente: se puede correr varias veces sin romper nada.
#
# Para crear el usuario administrador sin interacción:
#   CREATE_ADMIN_USERNAME=admin CREATE_ADMIN_PASSWORD=Segura1234! ./install.sh

PANEL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PANEL_DIR"

echo "======================================"
echo " Instalador del panel IA"
echo " Directorio: $PANEL_DIR"
echo "======================================"
echo

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------
command_exists() {
  command -v "$1" >/dev/null 2>&1
}

warn() { echo -e "\033[1;33m[warn]\033[0m $*"; }
ok()   { echo -e "\033[0;32m[ok]\033[0m   $*"; }

# -----------------------------------------------------------------------------
# 1. Verificar dependencias
# -----------------------------------------------------------------------------
if ! command_exists bun; then
  echo "Bun no está instalado. Instalando..."
  curl -fsSL https://bun.sh/install | bash
  # Recargar PATH para esta sesión
  export PATH="$HOME/.bun/bin:$PATH"
fi

bun --version

if ! command_exists git; then
  warn "git no está instalado. Instalalo con: sudo apt install git"
fi

if ! command_exists openssl; then
  warn "openssl no está instalado. Algunos secrets no se generarán automáticamente."
fi

if ! command_exists ffmpeg || ! command_exists ffprobe; then
  warn "ffmpeg o ffprobe no están instalados. La post-producción de video/audio no funcionará."
  warn "Instalalos con: sudo apt install ffmpeg"
fi

# -----------------------------------------------------------------------------
# 2. Variables de entorno mínimas
# -----------------------------------------------------------------------------
if [ ! -f .env ]; then
  echo
  echo "Creando .env desde .env.example..."
  cp .env.example .env
  echo "IMPORTANTE: editá .env con tus credenciales antes de usar el panel."
else
  echo ".env ya existe, no se sobreescribe."
fi

# Generar secrets si están vacíos o tienen placeholders
random_hex() {
  if command_exists openssl; then
    openssl rand -hex 32
  else
    head -c 64 /dev/urandom | xxd -p | tr -d '\n'
  fi
}

set_env_if_empty() {
  local key="$1"
  local value
  if grep -qE "^${key}=(cambia_esto|$)" .env 2>/dev/null; then
    value="$(random_hex)"
    sed -i "s|^${key}=.*|${key}=${value}|" .env
    echo "Generado ${key}."
  fi
}

set_env_if_missing() {
  local key="$1"
  local value="$2"
  if ! grep -qE "^${key}=" .env 2>/dev/null; then
    echo "${key}=${value}" >> .env
    echo "Generado ${key}."
  fi
}

set_env_if_empty "SESSION_SECRET"
set_env_if_empty "PANEL_ENCRYPTION_KEY"
set_env_if_empty "WATCHDOG_TOKEN"

# Identificador único de esta instalación.
set_env_if_missing "INSTANCE_ID" "$(cat /proc/sys/kernel/random/uuid 2>/dev/null || openssl rand -hex 16)"

# -----------------------------------------------------------------------------
# 3. Dependencias
# -----------------------------------------------------------------------------
echo
echo "Instalando dependencias..."
bun install

# -----------------------------------------------------------------------------
# 4. Base de datos
# -----------------------------------------------------------------------------
echo
echo "Ejecutando migraciones..."
bun run migrate

# -----------------------------------------------------------------------------
# 5. Admin inicial
# -----------------------------------------------------------------------------
echo
echo "Creando usuario administrador inicial..."
if [ -n "${CREATE_ADMIN_USERNAME:-}" ] && [ -n "${CREATE_ADMIN_PASSWORD:-}" ]; then
  bun run create-admin "$CREATE_ADMIN_USERNAME" "$CREATE_ADMIN_PASSWORD"
else
  bun run create-admin
fi

# -----------------------------------------------------------------------------
# 6. Build
# -----------------------------------------------------------------------------
echo
echo "Compilando panel..."
bun run build

# -----------------------------------------------------------------------------
# 7. Tests opcionales
# -----------------------------------------------------------------------------
echo
echo "Ejecutando tests unitarios..."
# 'bun run test' migra primero la DB de test (scripts/migrate.ts);
# 'bun test' directo falla en instalaciones vírgenes (tablas inexistentes).
bun run test || warn "Algunos tests fallaron. Revisá los logs arriba."

# -----------------------------------------------------------------------------
# 8. Servicios systemd (mejor esfuerzo)
# -----------------------------------------------------------------------------
echo
if command_exists systemctl && systemctl --user status >/dev/null 2>&1; then
  echo "Instalando/actualizando servicios systemd de usuario..."
  mkdir -p ~/.config/systemd/user/
  cp -f systemd/comway-panel.service ~/.config/systemd/user/
  cp -f systemd/comway-watchdog.service ~/.config/systemd/user/
  # Ajustar la ruta de trabajo a la instalación real.
  sed -i "s|^WorkingDirectory=.*|WorkingDirectory=${PANEL_DIR}|" ~/.config/systemd/user/comway-panel.service
  sed -i "s|^WorkingDirectory=.*|WorkingDirectory=${PANEL_DIR}|" ~/.config/systemd/user/comway-watchdog.service
  systemctl --user daemon-reload
  systemctl --user enable comway-panel.service
  systemctl --user enable comway-watchdog.service
  # Sin linger, el systemd --user muere al cerrar la última sesión SSH
  # y los servicios (panel/watchdog) se detienen. Obligatorio en servidores.
  if command -v loginctl >/dev/null 2>&1; then
    sudo loginctl enable-linger "$USER" 2>/dev/null \
      || loginctl enable-linger "$USER" 2>/dev/null \
      || warn "No se pudo activar linger. Los servicios se detendrán al cerrar la sesión."
  fi
  ok "Servicios systemd instalados. Inicialos con:"
  echo "  systemctl --user start comway-panel.service"
  echo "  systemctl --user start comway-watchdog.service"
else
  warn "systemd --user no está disponible. Se omitió la instalación de servicios."
fi

# -----------------------------------------------------------------------------
# 9. Optional: prepare SSL (Let's Encrypt)
# -----------------------------------------------------------------------------
echo
if command -v apt-get >/dev/null 2>&1; then
  echo "Para exponer el panel con dominio propio y HTTPS, ejecutá como root:"
  echo "  sudo PANEL_DOMAIN=panel.tudominio.com ADMIN_EMAIL=admin@tudominio.com ./scripts/setup-ssl.sh"
  echo "Eso instala nginx + certbot, obtiene el certificado y configura el reverse proxy."
  echo
fi

# -----------------------------------------------------------------------------
# 10. Resumen
# -----------------------------------------------------------------------------
echo
echo "======================================"
echo " Instalación completa"
echo "======================================"
echo
echo "Para iniciar en modo desarrollo:"
echo "  cd $PANEL_DIR"
echo "  bun run dev"
echo
echo "Para producción con systemd:"
echo "  systemctl --user start comway-panel.service"
echo "  systemctl --user start comway-watchdog.service"
echo
echo "Recordá editar .env con PANEL_URL, credenciales de redes sociales y proveedores de IA."
echo
echo "Logs en tiempo real:"
echo "  journalctl --user -u comway-panel.service -f"
echo "  journalctl --user -u comway-watchdog.service -f"
