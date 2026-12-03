---
title: Instalar El Panel IA
description: Desde la carpeta panel:
audience: user
tags: [guides, installation, instalar, panel, ia]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> Guía completa para instalar el Panel IA en un servidor Linux limpio. Reemplazá las rutas y nombres de servicio por los de tu entorno.
> Para una instalación automática de todo el sistema, mirá el script `install.sh` y el `REQUIREMENTS.md` de la raíz del repositorio.

# 🛠️ Instalar el Panel IA

## Requisitos previos

### Servidor
- Linux reciente (Ubuntu 22.04/24.04, Debian 12, o LXC de Proxmox).
- Acceso SSH con usuario no-root que pueda usar `systemd --user`.
- Conexión a internet.

### Software necesario

| Componente | Mínimo | Para qué se usa |
|---|---|---|
| Bun | 1.1+ | Runtime del panel (obligatorio). |
| Node.js | 22.12+ | Astro y herramientas del sitio web. |
| npm | 10+ | Viene con Node; fallback si no usás Bun. |
| Git | 2.x | Clonar/actualizar. |
| SQLite | 3.x | Incluido vía `bun:sqlite`; no requiere instalación extra. |
| openssl | — | Generar secrets automáticamente. |
| ffmpeg + ffprobe | — | Requerido para post-producción de video y audio/video mix. |
| cURL | — | Scripts de deploy y verificación. |

---

## Paso 1 — Instalar dependencias del sistema

```bash
# Ubuntu / Debian
sudo apt update
sudo apt install -y git nodejs npm ffmpeg openssl curl

# Verificar versiones
node --version   # >= 22.12.0
npm --version    # >= 10
ffmpeg -version  # debe existir
```

### Instalar Bun

```bash
curl -fsSL https://bun.sh/install | bash
source ~/.bashrc
bun --version
```

> [!TIP]
> Sitio oficial: [bun.sh](https://bun.sh)

---

## Paso 2 — Descargar el proyecto

```bash
# Ejemplo: clonar en /opt/comway-FINAL
cd /opt
git clone <URL_DEL_REPO> comway-FINAL
cd comway-FINAL/panel
```

> [!WARNING]
> Si no usás Git, copiá la carpeta al servidor por SCP/rsync, pero **no** subas `.env`, claves SSH ni bases de datos al repositorio.

---

## Paso 3 — Instalación automática (recomendada)

Desde la carpeta `panel`:

```bash
./install.sh
```

El script es **idempotente** y realiza:
1. Verificación de dependencias (Bun, git, ffmpeg, openssl).
2. Creación de `.env` desde `.env.example` si no existe.
3. Generación automática de `SESSION_SECRET`, `PANEL_ENCRYPTION_KEY` y `WATCHDOG_TOKEN`.
4. `bun install`.
5. Migraciones de base de datos.
6. Creación del usuario administrador (interactivo o vía variables de entorno).
7. `bun run build`.
8. Tests unitarios.
9. Instalación/actualización de las unidades systemd de usuario.

### Crear el admin sin interacción

```bash
CREATE_ADMIN_USERNAME=admin CREATE_ADMIN_PASSWORD='TuClaveSegura1234!' ./install.sh
```

> [!IMPORTANT]
> La contraseña debe tener al menos 12 caracteres, mayúscula, minúscula, número y símbolo.

---

## Paso 4 — Instalación manual (alternativa)

Si preferís controlar cada paso:

```bash
cd /opt/comway-FINAL/panel

# 1. Variables de entorno
cp .env.example .env
nano .env

# 2. Dependencias
bun install

# 3. Base de datos
bun run migrate

# 4. Administrador
bun run create-admin

# 5. Build
bun run build

# 6. Tests
bun test
```

---

## Paso 5 — Configurar variables de entorno

```bash
cp .env.example .env
nano .env
```

### Campos obligatorios

| Variable | Descripción | Ejemplo / cómo obtener |
|---|---|---|
| `PORT` | Puerto donde escucha el panel | `4322` |
| `PANEL_URL` | URL pública o de red del panel | `https://panel.tuempresa.com` |
| `SITE_ROOT` | Ruta al sitio Astro (relativa al panel) | `../` |
| `SESSION_SECRET` | String aleatorio de al menos 32 caracteres | `openssl rand -hex 32` |
| `PANEL_ENCRYPTION_KEY` | Key para cifrar tokens en reposo | `openssl rand -hex 32` |
| `WATCHDOG_TOKEN` | Token para el endpoint `/admin/health-cooldown` | `openssl rand -hex 32` |

### Campos según proveedores que uses

- **Ollama local:** `OLLAMA_URL=http://ip:11434`
- **OpenRouter:** `OPENROUTER_API_KEY=sk-or-...`
- **OpenAI:** `OPENAI_API_KEY=sk-...`
- **Groq:** `GROQ_API_KEY=gsk_...`
- **LinkedIn:** `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_PAGE_CLIENT_ID`, etc.
- **X/Twitter:** `TWITTER_CLIENT_ID`, `TWITTER_CLIENT_SECRET`
- **Meta:** `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `INSTAGRAM_APP_ID`, etc.
- **Bluesky:** no requiere key en `.env` (se carga por cuenta).
- **TikTok:** `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`
- **Pinterest:** `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET`

### Integración MCP / SgChat

- `MCP_SERVER_ENABLED=true` — habilita el endpoint `/mcp`.
- `MCP_API_KEY` — key para autenticar a SgChat (`openssl rand -hex 32`).
- `MCP_ALLOWED_TOOLS` — array JSON de tools permitidas.
- `SOCIAL_BRIDGE_ENABLED=true` — habilita el puente social.
- `RETEIA_WEBHOOK_SECRET` — secreto para validar webhooks entrantes.

Ver guía completa en [Conectar SgChat por MCP](/admin/docs/guides/mcp-sgchat.md).

> [!INFO]
> Las credenciales de redes sociales también se cargan/editan desde la UI (`/admin/accounts`). Los valores de `.env` son fallback iniciales.

---

## Paso 6 — Compilar el panel

```bash
bun run build
```

Debería decir `Bundled X modules` sin errores.

---

## Paso 7 — Configurar servicios systemd

Si `install.sh` ya los instaló, solo iniciálos:

```bash
systemctl --user daemon-reload
systemctl --user start comway-panel.service
systemctl --user start comway-watchdog.service
```

### Instalación manual de las unidades

```bash
mkdir -p ~/.config/systemd/user/
cp systemd/comway-panel.service ~/.config/systemd/user/
cp systemd/comway-watchdog.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now comway-panel.service
systemctl --user enable --now comway-watchdog.service
```

### Verificar

```bash
systemctl --user status comway-panel.service
systemctl --user status comway-watchdog.service
```

### Logs

```bash
journalctl --user -u comway-panel.service -f
journalctl --user -u comway-watchdog.service -f
```

> [!TIP]
> Los archivos de servicio usan `%h` (home del usuario) para no depender del nombre de usuario. Si instalaste el proyecto en una ruta distinta a `~/comway-FINAL/panel`, editá `WorkingDirectory` en ambas unidades.

---

## Paso 8 — Acceder al panel

Desde tu navegador:

```
http://<IP_DEL_SERVIDOR>:4322/admin
```

Ingresá con el usuario y contraseña creados. Configurá el 2FA (en el primer login te va a pedir escanear un código QR). Ver [Login y 2FA](/admin/docs/guides/LOGIN_AND_2FA.md).

---

## Paso 9 — Configuración inicial recomendada

1. Andá a `/admin/brand` y cargá los datos de tu empresa. Ver [Configuración de Marca](/admin/docs/guides/BRAND_SETUP.md).
2. Andá a `/admin/settings` → **Configuración de LLMs** (`/admin/settings/llm`) y agregá al menos un LLM. Ver [Configurar LLM](/admin/docs/guides/LLM_SETUP.md).
3. Andá a `/admin/accounts` y conectá las redes sociales que vayas a usar.
4. Andá a `/admin/help` y seguí las guías paso a paso.

> [!TIP]
> Creá los usuarios de tu equipo desde `/admin/users` y configurá el dominio con HTTPS antes de conectar las redes sociales. Ver [Usuarios y Roles](/admin/docs/guides/USERS_AND_ROLES.md) y [HTTPS con Let's Encrypt](/admin/docs/guides/SSL_SETUP.md).

---

## Paso 10 — Reverse proxy, SSL y dominio

Para exponer el panel con dominio y HTTPS, recomendamos **Caddy** (automático con Let's Encrypt) o **nginx**.

### Caddy (recomendado)

```caddy
panel.tudominio.com {
  reverse_proxy localhost:4322
}
```

### nginx

```nginx
server {
  listen 443 ssl http2;
  server_name panel.tudominio.com;

  ssl_certificate /ruta/a/cert.pem;
  ssl_certificate_key /ruta/a/key.pem;

  location / {
    proxy_pass http://127.0.0.1:4322;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

> [!IMPORTANT]
> Configurá `TRUSTED_PROXIES` en `.env` con la IP del reverse proxy para que el panel lea correctamente `X-Forwarded-For`.

---

## Paso 11 — Backups

La base de datos vive en `database/panel.db` (salvo que definas `DATABASE_PATH` en `.env`).

El panel no guarda backups locales automáticos: el backup automático (cada 6 horas) sube la base a destinos **SFTP o S3** que configures en `/admin/backups`. Configurá al menos un destino remoto ahí.

Para backups locales manuales:

```bash
sqlite3 database/panel.db ".backup database/backups/panel-$(date +%Y%m%d-%H%M%S).db"
```

> [!WARNING]
> Si no configurás un destino remoto en `/admin/backups`, el único backup es el manual. No actualices el panel sin un backup reciente de `database/panel.db` y `.env`.

---

## Paso 12 — Actualizaciones

```bash
cd /opt/comway-FINAL/panel
git pull
bun install
bun run migrate
bun run build
systemctl --user restart comway-panel.service
systemctl --user restart comway-watchdog.service
```

> [!WARNING]
> Antes de actualizar, hacé un backup de `database/panel.db` y de `.env`.

---

## Paso 13 — Mover el panel a otro servidor

1. En el servidor destino, clonar el repo y correr `./install.sh` (o la instalación manual).
2. Copiar **solo** los archivos de datos y configuración:
   - `panel/.env`
   - `panel/database/panel.db`
   - `panel/database/backups/`
   - `public/generated/` (imágenes/videos generados)
   - `public/brand/` (logos y favicons subidos)
3. NO copiar:
   - `node_modules/`, `panel/node_modules/`
   - `dist/`, `panel/dist/`
   - `.env.example` como `.env` sin ajustar
   - claves SSH o certificados
4. Ajustar en `.env`:
   - `PANEL_URL`
   - `SITE_ROOT` (si cambió la ruta)
   - `DEPLOY_*` (si cambian los destinos)
   - Redirect URIs de OAuth en las apps de cada red social.
5. Recrear/actualizar las unidades systemd si cambió la ruta de instalación.
6. Reiniciar servicios y verificar logs.

> [!INFO]
> El panel no contiene datos específicos de servidor en el código fuente. Toda la configuración sensible está en `.env` o en la base de datos.

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| El panel no inicia | Revisá que existan `SESSION_SECRET`, `PANEL_ENCRYPTION_KEY` y `WATCHDOG_TOKEN` en `.env`. Revisá los logs: `journalctl --user -u comway-panel.service -n 50`. Verificá que el puerto `PORT` no esté ocupado: `ss -tlnp \| grep 4322`. |
| "Missing required environment variable: SESSION_SECRET" | Generalo con `openssl rand -hex 32` y pegalo en `.env`. |
| LinkedIn / OAuth falla | Las URLs de callback en la app del proveedor deben coincidir **exactamente** con `PANEL_URL` + ruta de callback. Si usás dominio, no incluyas el puerto. Si usás reverse proxy, la callback debe apuntar al dominio público. |
| Watchdog reinicia constantemente | Puede ser rate limit de un proveedor de IA. Revisá `/admin/notifications`. El watchdog entra en backoff exponencial; no reinicia indefinidamente. |
| ffmpeg no encontrado | `sudo apt install ffmpeg && which ffmpeg` |
| Permiso denegado al copiar servicios systemd | Asegurate de que `systemctl --user` funcione y de que tu usuario tenga `$HOME/.config/systemd/user/`. |
| Más ayuda | Ver [Solución de Problemas](/admin/docs/guides/TROUBLESHOOTING.md). |
