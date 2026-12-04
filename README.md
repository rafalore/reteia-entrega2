# Comway — Sitio web corporativo + Panel IA

Sistema integral para **Comway SRL** (ISP / soluciones tech, AR · PY · CL), compuesto por:

1. **Sitio web estático** — Astro 6 + Tailwind CSS v4, multi-idioma (`es`, `en`, `zh`, `pt`).
2. **Panel IA** — backend en Bun/Hono/SQLite para generar contenido, gestionar redes sociales, publicar artículos, generar imágenes/video/audio y hacer deploy del sitio.

> Este repo está preparado para instalarse desde cero en cualquier servidor Linux. No contiene datos sensibles hardcodeados: todas las claves, URLs y credenciales se leen desde variables de entorno (`~/.env` para PHP, `panel/.env` para el panel).


> **Agents course — Entrega 2 (Co-Work Real / Zero Blind Buttons):** see [`panel/ENTREGA2.md`](panel/ENTREGA2.md) — requirement → code → test → evidence map; verify everything with `cd panel && bun run test:entrega2`.
---

## Requisitos

| Componente | Versión mínima | Notas |
|---|---|---|
| **Bun** | 1.1+ | Runtime principal del panel. [Instalación](https://bun.sh/install) |
| **Node.js** | 22.12+ | Requerido por Astro y algunas herramientas. |
| **npm** | 10+ | Viene con Node; fallback si no usás Bun. |
| **Git** | 2.x | Para clonar/actualizar. |
| **PHP** | 8.1+ | Solo en el servidor de hosting para `submit-form.php` y `api/geo.php`. |
| **SQLite** | 3.x | Incluido vía `bun:sqlite`; no requiere instalación extra. |
| **cURL** | — | Requerido por el backend PHP. |

> El sitio web puede correrse localmente solo con Bun/Node. El panel requiere Bun.

---

## Instalación rápida

Si tenés Bun instalado, podés instalar todo en un solo paso:

```bash
git clone <URL_DEL_REPO> /home/claude/comway-FINAL
cd /home/claude/comway-FINAL
./install.sh
```

El script `install.sh` es idempotente y hace lo siguiente:

1. Valida requisitos (git, node, npm, bun).
2. Instala dependencias del sitio web y del panel.
3. Crea `.env` y `panel/.env` desde los `.env.example` si no existen.
4. Genera automáticamente `SESSION_SECRET`, `PANEL_ENCRYPTION_KEY` y `WATCHDOG_TOKEN`.
5. Compila el sitio web (`bun run build`).
6. Ejecuta migraciones de SQLite.
7. Crea el usuario administrador inicial.
8. Compila el panel (`bun run build`).

Después de correrlo, revisá y completá las variables de entorno y seguí la [configuración inicial](#configuración-inicial-recomendada).

---

## Instalación paso a paso

### 1. Clonar el repositorio

```bash
git clone <URL_DEL_REPO> /home/claude/comway-FINAL
cd /home/claude/comway-FINAL
```

> Reemplazá la ruta por la que corresponda a tu entorno.

### 2. Instalar dependencias del sitio web

```bash
bun install
# o, si no tenés Bun:
npm install
```

### 3. Configurar variables de entorno

El sistema usa **dos archivos `.env` independientes**:

| Archivo | Quién lo consume | Ubicación objetivo en producción |
|---|---|---|
| `~/.env` (root del proyecto) | Backend PHP (`submit-form.php`, `api/geo.php`) | Un nivel arriba de `public_html/` (fuera de web root) |
| `panel/.env` | Panel IA (Bun) | Dentro de `panel/` |

#### Root `.env` (PHP)

```bash
cp .env.example .env
# Editar con nano/vim:
nano .env
```

Ver la sección [Configuración de `.env`](#configuración-de-env) para el significado de cada variable.

#### Panel `.env`

```bash
cd panel
cp .env.example .env
nano .env
cd ..
```

### 4. Instalar dependencias del panel

```bash
cd panel
bun install
cd ..
```

### 5. Ejecutar migraciones y crear el administrador

```bash
cd panel
bun run migrate
bun run create-admin
# Te pedirá username, email y contraseña segura.
cd ..
```

### 6. Compilar el panel (producción)

```bash
cd panel
bun run build
cd ..
```

---

## Configuración de `.env`

### Root `.env` (backend PHP)

```bash
# SMTP — usado por PHPMailer en submit-form.php
EMAIL_HOST=smtp.example.com          # Servidor SMTP
EMAIL_PORT=465                       # Puerto (465 SSL / 587 STARTTLS)
EMAIL_USER=info@example.com          # Usuario SMTP
EMAIL_PASS=                          # Contraseña SMTP (mínimo 16 caracteres recomendado)
EMAIL_TO=info@example.com            # Destinatario de los formularios

# Cloudflare Turnstile — secreto server-side
TURNSTILE_SECRET_KEY=                # Secret key (la sitekey pública va en src/config/turnstile.ts)

# IPInfo — usado por /api/geo.php para detectar país del visitante
IPINFO_TOKEN=                        # Token de ipinfo.io (gratuito)
```

> El archivo root `.env` **debe estar fuera de `public_html/`** en producción. `submit-form.php` lo busca en `dirname(__DIR__)`, es decir, un nivel arriba de la carpeta donde vive el script.

### `panel/.env`

#### Básicas (obligatorias)

```bash
PORT=4322                                       # Puerto del panel
NODE_ENV=development                            # development | production
PANEL_URL=http://localhost:4322                 # URL pública completa del panel
SITE_ROOT=../                                   # Ruta al sitio Astro, relativa al panel

# Seguridad
SESSION_SECRET=                                 # openssl rand -hex 32
PANEL_ENCRYPTION_KEY=                           # openssl rand -hex 32
WATCHDOG_TOKEN=                                 # openssl rand -hex 32
TRUSTED_PROXIES=                                # IPs/rangos CIDR de proxies confiables
```

> `SESSION_SECRET`, `PANEL_ENCRYPTION_KEY` y `WATCHDOG_TOKEN` deben generarse con `openssl rand -hex 32` y nunca compartirse.

#### LLMs

```bash
OLLAMA_URL=                                     # Ej: http://localhost:11434
OLLAMA_MODEL=                                   # Ej: llama3
OPENROUTER_API_KEY=                             # sk-or-...
OPENROUTER_MODEL=                               # Ej: google/gemini-2.0-flash-exp:free
OPENAI_API_KEY=                                 # sk-...
OPENAI_MODEL=                                   # Ej: gpt-4o
GROQ_API_KEY=                                   # gsk_...
GROQ_MODEL=                                     # Ej: llama3-70b-8192
```

#### Redes sociales

```bash
# LinkedIn
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
LINKEDIN_REDIRECT_URI=http://localhost:4322/admin/linkedin/callback
LINKEDIN_PAGE_CLIENT_ID=
LINKEDIN_PAGE_CLIENT_SECRET=
LINKEDIN_PAGE_REDIRECT_URI=http://localhost:4322/admin/linkedin/page-callback
LINKEDIN_COMMUNITY_CLIENT_ID=
LINKEDIN_COMMUNITY_CLIENT_SECRET=
LINKEDIN_COMMUNITY_REDIRECT_URI=http://localhost:4322/admin/linkedin/community-callback

# X / Twitter
TWITTER_CLIENT_ID=
TWITTER_CLIENT_SECRET=
TWITTER_REDIRECT_URI=http://localhost:4322/admin/twitter/callback

# Meta (Facebook / Instagram)
FACEBOOK_APP_ID=
FACEBOOK_APP_SECRET=
FACEBOOK_REDIRECT_URI=http://localhost:4322/admin/facebook/callback
INSTAGRAM_APP_ID=
INSTAGRAM_APP_SECRET=
INSTAGRAM_REDIRECT_URI=http://localhost:4322/admin/instagram/callback

# Bluesky
BLUESKY_SERVICE=https://bsky.social

# TikTok
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=
TIKTOK_REDIRECT_URI=http://localhost:4322/admin/tiktok/callback

# Pinterest
PINTEREST_APP_ID=
PINTEREST_APP_SECRET=
PINTEREST_REDIRECT_URI=http://localhost:4322/admin/pinterest/callback
```

> Las credenciales también pueden cargarse/editarse desde la UI (`/admin/accounts` y `/admin/settings`). Los valores de `.env` son fallback iniciales.

#### Imágenes

```bash
IMAGE_PROVIDER=pollinations           # pollinations, openai, stability, etc.
IMAGE_API_KEY=                        # Requerido por algunos providers
IMAGE_ENDPOINT=                       # URL base del API (si aplica)
IMAGE_MODEL=
IMAGE_SIZE=1024x1024
IMAGE_STEPS=30

# Branding automático sobre imágenes generadas
IMAGE_BRANDING_ENABLED=true
IMAGE_BRANDING_LOGO=public/brand/logo.webp
IMAGE_BRANDING_SLOGAN=
IMAGE_BRANDING_COMPANY_DATA=
IMAGE_BRANDING_POSITION=bottom-left
IMAGE_BRANDING_OVERLAY_OPACITY=0.72
IMAGE_BRANDING_TEXT_COLOR=#f8fafc
IMAGE_BRANDING_ACCENT_COLOR=#00f0ff
```

#### Video / Audio

El panel genera videos e imágenes a través de providers configurables en `/admin/settings` → Video/Audio. Ver:

- [`panel/docs/video.md`](panel/docs/video.md)
- [`panel/docs/audio.md`](panel/docs/audio.md)

#### Notificaciones

```bash
SLACK_WEBHOOK_URL=
NOTIFICATION_EMAIL_TO=
NOTIFICATION_EMAIL_FROM=panel@example.com
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_SECURE=false
```

#### Branding (fallbacks)

```bash
BRAND_COMPANY_NAME=
BRAND_SLOGAN=
BRAND_COMPANY_DATA=
BRAND_LOGO_PATH=
BRAND_FAVICON_PATH=
BRAND_PRIMARY_COLOR=
BRAND_SECONDARY_COLOR=
BRAND_ACCENT_COLOR=
BRAND_TEXT_COLOR=
BRAND_MUTED_COLOR=
BRAND_PANEL_TITLE=
BRAND_EMAIL_FROM_NAME=
BRAND_DEFAULT_BLOG_AUTHOR=
BRAND_WEBSITE_URL=
BRAND_WEBSITE_NAME=
```

> Estos valores pueden editarse desde `/admin/brand` y sobreescriben a los de `.env`.

#### Deploy del sitio web (opcional)

```bash
DEPLOY_SSH_KEY=                       # Ruta a la clave SSH privada
DEPLOY_SSH_HOST=usuario@host          # Host remoto
DEPLOY_SSH_USER=                      # Opcional
DEPLOY_SSH_OPTS_EXTRA=                # Ej: -o StrictHostKeyChecking=no
DEPLOY_SOURCE_DIR=                    # Por defecto SITE_ROOT
DEPLOY_TARGETS=[{"name":"Principal","source":"dist/","remotePath":"public_html/","verifyUrl":"https://example.com/"}]
```

> `DEPLOY_TARGETS` es un array JSON. Si no se configura, el build funciona pero el deploy vía UI devuelve un error informativo.

#### MCP Server y puente social con SgChat

```bash
MCP_SERVER_ENABLED=false          # true para exponer /mcp
MCP_API_KEY=                        # openssl rand -hex 32
MCP_ALLOWED_TOOLS=["get_publication_status","get_recent_analytics","get_deploy_status","get_content_inventory"]
SOCIAL_BRIDGE_ENABLED=false         # true para habilitar webhook de mensajes entrantes
RETEIA_WEBHOOK_SECRET=              # openssl rand -hex 32
```

Ver guía completa en [`panel/docs/guides/mcp-sgchat.md`](panel/docs/guides/mcp-sgchat.md).

> Para ver **todas** las variables disponibles, consultar [`panel/.env.example`](panel/.env.example).

---

## Cómo correr el sitio web

### Desarrollo

```bash
cd /home/claude/comway-FINAL
bun run dev
# http://localhost:4321
```

### Build

```bash
bun run build
```

Genera la carpeta `dist/` con el sitio estático.

### Preview

```bash
bun run preview
```

Sirve localmente la carpeta `dist/`.

---

## Cómo correr el panel

### Desarrollo

```bash
cd /home/claude/comway-FINAL/panel
bun run dev
# http://localhost:4322/admin
```

### Build

```bash
cd /home/claude/comway-FINAL/panel
bun run build
```

Genera `panel/dist/index.js`.

### Producción

```bash
cd /home/claude/comway-FINAL/panel
bun run build
NODE_ENV=production bun run dist/index.js
```

Recomendamos correrlo como servicio `systemd` (ver [`panel/INSTALL.md`](panel/INSTALL.md)).

```bash
cd /home/claude/comway-FINAL/panel
systemctl --user daemon-reload
systemctl --user enable --now comway-panel.service
systemctl --user enable --now comway-watchdog.service
```

---

## Cómo correr migraciones y crear admin

```bash
cd /home/claude/comway-FINAL/panel

# Crear/actualizar base de datos SQLite
bun run migrate

# Crear usuario administrador (interactivo, sin defaults inseguros)
bun run create-admin
```

El comando `create-admin` solicitará:

- `username`
- `email`
- `contraseña` (mínimo 12 caracteres, mayúscula, minúscula, número y símbolo)

En el primer login el usuario debe usar el código TOTP inicial y configurar su 2FA.

---

## Configuración de funcionalidades

### LinkedIn y otras redes sociales

1. Crear las apps de desarrollador en cada plataforma.
2. Configurar las **URLs de redirección OAuth** exactamente iguales a las de tu panel (cambiar `localhost:4322` por tu dominio en producción).
3. Copiar `Client ID` y `Client Secret` en `panel/.env` o cargarlos en `/admin/accounts`.
4. Ir a `/admin/community` y conectar cada cuenta.

Guías detalladas:

- [LinkedIn](panel/docs/linkedin.md)
- [X / Twitter](panel/docs/x.md)
- [Facebook](panel/docs/facebook.md)
- [Instagram](panel/docs/instagram.md)
- [Bluesky](panel/docs/bluesky.md)
- [TikTok](panel/docs/tiktok.md)
- [Pinterest](panel/docs/pinterest.md)

### LLMs

Ver [`panel/docs/llm.md`](panel/docs/llm.md). Resumen:

1. Obtener API key del proveedor elegido.
2. Ir a `/admin/settings` → **Agregar LLM**.
3. Completar provider, endpoint, key, modelo.
4. Hacer clic en **Probar conexión**.
5. Establecer el default y ordenar fallback con las flechas.

### Imágenes

Ver [`panel/docs/image.md`](panel/docs/image.md). Por defecto usa **Pollinations.ai** (no requiere API key). Para otros providers, configurar `IMAGE_PROVIDER`, `IMAGE_API_KEY` y `IMAGE_ENDPOINT`.

El branding automático (logo, slogan, datos de empresa) se configura en `/admin/brand`.

### Video

Ver [`panel/docs/video.md`](panel/docs/video.md). El panel soporta generación de videos a partir de imágenes iniciales/finales y text overlays.

### Audio

Ver [`panel/docs/audio.md`](panel/docs/audio.md). Soporta música, FX y voice-over.

---

## Cómo deployar

### Opción A — Deploy manual con `rsync`

```bash
cd /home/claude/comway-FINAL
bun run build

# Ejemplo genérico (adaptar host, usuario y ruta)
rsync -avz --delete \
  -e "ssh -i /ruta/a/llave.pem" \
  dist/ usuario@host:public_html/
```

### Opción B — Script `scripts/deploy.sh`

El script usa variables de entorno (no valores hardcodeados):

```bash
export DEPLOY_SSH_KEY=/ruta/a/llave.pem
export DEPLOY_SSH_HOST=usuario@host
# Opcional:
# export DEPLOY_SSH_OPTS_EXTRA="-o StrictHostKeyChecking=no"

# Si tus dominios no son comway.com.ar / comway.com.py:
# export AR_DOMAIN=example.com
# export PY_DOMAIN=secundario.example.com

cd /home/claude/comway-FINAL
./scripts/deploy.sh
```

> El script original tenía credenciales hardcodeadas. Ahora requiere que configures `DEPLOY_SSH_KEY` y `DEPLOY_SSH_HOST`.
>
> `scripts/restructure-urls.py` (llamado por `deploy.sh`) acepta `AR_DOMAIN` y `PY_DOMAIN` para generar `dist-final-ar/` y `dist-final-py/` con los dominios correctos.

### Opción C — Deploy desde el panel

1. Configurar `DEPLOY_*` en `panel/.env`.
2. Ir a `/admin/deploy`.
3. Hacer clic en **Build y deploy**.
4. Verificar que los sitios respondan HTTP 200.

Ver [`panel/docs/deploy.md`](panel/docs/deploy.md).

### Notas de seguridad para deploy

- **Nunca** subas `.env` al servidor público.
- Usá **SSH keys** sin contraseña; evitá contraseñas planas en scripts.
- El backend PHP (`submit-form.php`, `api/geo.php`, `vendor/`) debe vivir en `public_html/`, pero su `.env` debe estar un nivel arriba (`~/` relativo a `public_html/`).

---

## Configuración inicial recomendada

Después de correr `install.sh` (o la instalación manual):

1. **Completá `.env` y `panel/.env`** con credenciales reales.
2. **Marca / brand:** andá a `/admin/brand` y cargá los datos de tu empresa.
3. **LLM:** andá a `/admin/settings` y agregá al menos un proveedor.
4. **Redes sociales:** andá a `/admin/accounts` y conectá las cuentas que vayas a usar.
5. **Deploy:** configurá `DEPLOY_*` en `panel/.env` o exportalas antes de correr `scripts/deploy.sh`.

---

## Estructura del proyecto

```
comway-FINAL/
├── .env.example              # Variables para backend PHP
├── install.sh                # Instalación automatizada desde cero
├── package.json              # Sitio web Astro
├── astro.config.mjs
├── src/                      # Componentes, layouts, páginas Astro
├── public/                   # Assets estáticos + backend PHP
│   ├── submit-form.php       # Endpoint de contacto
│   ├── api/geo.php           # Proxy ipinfo
│   └── vendor/               # PHPMailer + phpdotenv
├── scripts/
│   └── deploy.sh             # Deploy vía rsync (usa env vars)
└── panel/                    # Panel IA
    ├── .env.example          # Variables del panel
    ├── package.json
    ├── src/                  # Código fuente Hono
    ├── scripts/
    │   ├── migrate.ts        # Migraciones SQLite
    │   └── create-admin.ts   # Crear admin inicial
    ├── database/             # SQLite (ignorado por git)
    └── docs/                 # Guías de usuario
```

---

## Tests

### Panel (Entrega 2)

Desde la raíz de un clon limpio:

```bash
bun test          # instala las dependencias del panel y corre la verificación de la entrega (test:entrega2)
bun run test      # lo anterior + la suite completa del panel (cd panel && bun test)
```

O directamente en el panel:

```bash
cd panel
bun install --frozen-lockfile
bun run test:entrega2   # contratos, auditoría tenant-scope, tests Co-Work y e2e
bun test                # suite completa del panel
```

`bun test` en la raíz solo corre `tests-root/` (ver `bunfig.toml`): el panel y el asistente tienen su propia suite y preload.

`test:entrega2` descarga Chromium para el e2e (`playwright install chromium`). En una máquina sin las librerías del sistema que necesita Chromium, instalalas una vez con `cd panel && bunx playwright install --with-deps chromium` (requiere root).

### Sitio web

```bash
cd /home/claude/comway-FINAL
# Astro no incluye tests por defecto; el build es la validación principal:
bun run build
```

---

## Seguridad

- No commitees `.env`, `panel/.env`, claves SSH ni bases de datos.
- El `.gitignore` ya excluye estos archivos.
- El panel aplica rate limiting, password policy, 2FA y encriptación de API keys en reposo.
- Ver [`panel/SECURITY.md`](panel/SECURITY.md) para más detalles.

---

## Solución de problemas

| Síntoma | Posible causa | Solución |
|---|---|---|
| `submit-form.php` no envía mails | Falta `~/.env` o SMTP mal configurado | Revisar logs de PHP y variables SMTP. |
| Panel no inicia | Falta `SESSION_SECRET` o `PANEL_ENCRYPTION_KEY` | Generar con `openssl rand -hex 32`. |
| LinkedIn OAuth falla | Redirect URI no coincide | Asegurar que incluya puerto y protocolo exactos. |
| Deploy falla | No hay `DEPLOY_SSH_KEY` / `DEPLOY_SSH_HOST` | Exportar las variables antes de correr `deploy.sh`. |

Para más ayuda ver [`panel/docs/INDEX.md`](panel/docs/INDEX.md) y [`panel/INSTALL.md`](panel/INSTALL.md).

---

## Licencia

Uso exclusivo del cliente. No redistribuir sin autorización.
