---
title: Helper De Ffmpeg
description: El panel usa ffmpeg y ffprobe para ejecutar tareas de video localmente, sin depender exclusivamente de APIs externas. Esta guía explica cómo verificar que…
audience: user
tags: [guides, ffmpeg, helper]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Asistente de diagnóstico e instalación de ffmpeg / ffprobe en el servidor.

# 🎬 Helper de ffmpeg

El panel usa **ffmpeg** y **ffprobe** para ejecutar tareas de video localmente, sin depender exclusivamente de APIs externas. Esta guía explica cómo verificar que estén instalados, interpretar los indicadores del panel e instalarlos en tu sistema operativo.

## ¿Qué hace ffmpeg en Reteia?

- Renderiza videos de prueba sin consumir créditos de APIs externas.
- Mezcla pistas de audio generadas con videos.
- Aplica overlays de texto, branding y post-producción.
- Inspecciona dimensiones, duración y metadatos de archivos de video.

## ¿Cuándo usar esta guía?

- Antes de renderizar proyectos de video en `/admin/video-projects`.
- Si aparece una notificación que dice *"ffmpeg no está instalado"*.
- Cuando se migra la instancia a un nuevo servidor o contenedor.

## Verificar desde la línea de comandos

Desde la raíz del proyecto:

```bash
./scripts/check-ffmpeg.sh
```

Para consumir el resultado por otro script o pipeline:

```bash
./scripts/check-ffmpeg.sh --json
```

El script devuelve:

- Si `ffmpeg` y `ffprobe` están instalados.
- La versión detectada de cada uno.
- Soporte de codecs relevantes: `libx264`, `libx265` y `AAC`.
- El comando de instalación recomendado para tu sistema operativo.

## Verificar desde el panel

1. Andá a **Configurar → Configuración** (`/admin/settings-panel`).
2. Elegí el tile **Medios** (`/admin/settings/media`).
3. Revisá el estado de cada indicador:

| Indicador | Significado |
|---|---|
| **ffmpeg** | El ejecutable principal está disponible. |
| **ffprobe** | El analizador de metadatos está disponible. |
| **H.264 (libx264)** | Codec recomendado para compatibilidad web. |
| **HEVC (libx265)** | Codec opcional para videos de menor peso. |
| **AAC** | Codec de audio recomendado para MP4. |

4. Presioná **Verificar nuevamente** para refrescar el estado después de instalar o actualizar.

> [!TIP]
> Si tu usuario no ve la categoría **Medios**, necesitás los permisos `settings.view` y `video.view`.

## Instalación por sistema operativo

El panel detecta el sistema y muestra el comando correspondiente. Si preferís instalar manualmente, usá la tabla de abajo.

| Sistema | Comando |
|---|---|
| Debian / Ubuntu | `sudo apt-get update && sudo apt-get install -y ffmpeg` |
| RHEL / CentOS / Fedora (dnf) | `sudo dnf install -y ffmpeg` |
| RHEL / CentOS (yum) | `sudo yum install -y ffmpeg` |
| macOS (Homebrew) | `brew install ffmpeg` |
| Alpine | `apk add ffmpeg` |

Después de instalar, volvé a correr el script o presioná **Verificar nuevamente** en el panel.

## Variables de entorno opcionales

Si los binarios no están en el `PATH` o querés usar una versión específica:

```bash
export RETEIA_FFMPEG_PATH=/usr/local/bin/ffmpeg
export RETEIA_FFPROBE_PATH=/usr/local/bin/ffprobe
```

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| Notificación *"ffmpeg no está instalado"* | El servidor no tiene ffmpeg. | Seguí los comandos de instalación de esta guía. |
| Estado `ffmpeg: No` pero sí lo instalé | El binario no está en el `PATH` del proceso. | Definí `RETEIA_FFMPEG_PATH` o reiniciá el servicio. |
| Codec H.264 en `No` | ffmpeg fue compilado sin libx264. | Instalá el paquete completo de ffmpeg de tu distribución. |
| El botón **Verificar nuevamente** no cambia nada | El servidor aún no tiene permisos de ejecución o el script falló. | Corré `./scripts/check-ffmpeg.sh` a mano y revisá el error. |

## Véase también

- [VIDEO_AI_SETUP](/admin/docs/guides/VIDEO_AI_SETUP.md) — Configurar proveedores de IA de video.
- [VIDEO_POST_PRODUCTION](/admin/docs/guides/VIDEO_POST_PRODUCTION.md) — Crear proyectos con audio, texto y branding.
- [SETTINGS_PANEL](/admin/docs/guides/SETTINGS_PANEL.md) — Panel de configuración general.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
