# Requisitos para instalar Reteia (Comway Panel + Web)

## Hardware mínimo

| Entorno | CPU | RAM | Disco | Red |
|---|---|---|---|---|
| Solo panel + web sin IA local | 2 cores | 4 GB | 40 GB SSD | IP pública fija recomendada |
| Panel + web + Ollama local (CPU) | 4 cores | 16 GB | 80 GB SSD | IP pública fija |
| Panel + web + Ollama local (GPU) | 4 cores | 16 GB | 80 GB SSD | IP pública fija + GPU NVIDIA |

> Producción recomendada: **4 cores, 8 GB RAM, 80 GB SSD** si la IA corre en otro servidor (Ollama remoto / OpenRouter / APIs cloud).

## Sistema operativo

- Ubuntu 24.04 LTS (recomendado)
- Ubuntu 22.04 LTS
- Debian 12
- Cualquier Linux con `systemd --user` disponible

## Software necesario

| Componente | Versión | Para qué se usa |
|---|---|---|
| Git | 2.x | Clonar/actualizar el repositorio |
| Node.js | 22.12+ | Astro y herramientas del sitio web |
| npm | 10+ | Fallback si no usás Bun |
| Bun | 1.1+ | Runtime principal del panel |
| SQLite | 3.x | Incluido vía `bun:sqlite`; CLI útil para debug |
| OpenSSL | — | Generar secrets y certificados |
| ffmpeg + ffprobe | — | Post-producción de video/audio |
| cURL | — | Scripts de deploy y verificación |
| nginx | 1.24+ | Reverse proxy HTTPS (recomendado) |
| certbot | 2.x | Certificados Let's Encrypt |

## Red y dominio

- Puerto 80 y 443 abiertos para HTTPS (Let's Encrypt).
- Dominio apuntando al servidor (ej. `reteia.comway.com.ar`).
- Si usás un puerto alternativo (ej. 27443), el dominio no es obligatorio pero sí recomendado.

## Ollama / IA

El panel puede usar varias fuentes de IA:

1. **Ollama local** en el mismo servidor: requiere GPU NVIDIA o CPU potente con 16 GB+ RAM.
2. **Ollama remoto** (tu LXC actual): requiere un túnel seguro (WireGuard/Tailscale) o proxy con auth.
3. **APIs cloud** (OpenRouter, OpenAI, Anthropic, Groq, etc.): solo necesitan conexión a internet y API key.

> **Recomendación:** en producción cloud, usá APIs cloud u Ollama en el mismo VPS con GPU. Conectar por internet a tu Ollama local sin VPN es riesgoso.

## Servidor de licencias (self-hosted)

Reteia incluye un servidor de licencias propio en `panel/license-server/`:

- Corre como un proceso separado (puerto 4323 por defecto) o en la misma máquina que el panel.
- Usa SQLite y firmas Ed25519.
- En instalaciones nuevas, `install.sh` puede levantarlo automáticamente y activar una trial de 7 días.
- Para producción con múltiples instancias, se recomienda hostear el license server en un VPS dedicado o en el ops dashboard.

## Variables de entorno importantes

Además de las credenciales de redes sociales e IA, el instalador configura:

- `INSTANCE_ID` — identificador único de la instalación.
- `RETEIA_LICENSE_SERVER_URL` — URL del servidor de licencias.
- `RETEIA_LICENSE_TOKEN` — token JWT de licencia.
- `RETEIA_LICENSE_PUBLIC_KEY` — clave pública para validar el token.
- `OPS_DASHBOARD_URL` / `OPS_API_KEY` — para telemetry hacia el ops dashboard (opcional).
- `RELEASE_SERVER_URL` / `UPDATE_PUBLIC_KEY` — para actualizaciones automáticas (opcional).

## Credenciales que necesitás tener a mano

- GitHub token (para clonar repo privado) o URL del repo público.
- Credenciales de cada red social que vayas a conectar (LinkedIn, X, Facebook, etc.).
- API keys de proveedores de IA (OpenRouter, OpenAI, etc.).
- Datos SMTP si querés enviar mails.
- `LICENSE_SERVER_ADMIN_KEY` si querés administrar licenses por API.

## Instalación automática

```bash
curl -fsSL https://raw.githubusercontent.com/rafalore/comway-final-website/main/install.sh | bash
```

O descargando primero:

```bash
git clone https://github.com/rafalore/comway-final-website.git /opt/comway-FINAL
cd /opt/comway-FINAL
./install.sh
```

> Reemplazá la URL del repo por la oficial que uses.
