---
title: Configurar IA De Audio
description: Documentación técnica de Reteia.
audience: user
tags: [guides, audio, ai, configurar, ia]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Configurá el proveedor de audio para agregar música, efectos de sonido o voice-over a tus videos.

# 🔊 Configurar IA de Audio

## Proveedores soportados

| Proveedor | Tipo | Requiere key |
|---|---|---|
| **ElevenLabs** | Voz, música, FX | ✅ Sí |
| **Suno** | Música | ✅ Sí |
| **Udio** | Música | ✅ Sí |
| **Stable Audio** | FX / música | ✅ Sí |

---

## 🗣️ Opción A — ElevenLabs

1. Obtené una API key en 👉 [elevenlabs.io/app/settings/api-keys](https://elevenlabs.io/app/settings/api-keys).
2. Andá a **Configurar → Multimedia → Configuración de audio** (`/admin/audio-configs`).
3. Completá:
   - **Proveedor:** `elevenlabs`
   - **Endpoint:** `https://api.elevenlabs.io/v1`
   - **API Key:** tu key
   - **Modelo:** `eleven_multilingual_v2`
4. Hacé clic en **Crear** y después en **Test** (aparece en la fila de la config guardada).

---

## 🎵 Opción B — Suno

1. Obtené acceso en 👉 [suno.com](https://suno.com/).
2. En el panel:
   - **Proveedor:** `suno`
   - Endpoint según documentación oficial.

---

## 🎬 Usar audio en un video

1. Andá a **Crear → Generar video** (`/admin/video`).
2. En la sección **Audio**, elegí **Generar nuevo audio** (o **Audio generado existente** si ya tenés un audio job).
3. Seleccioná la **Configuración de audio**.
4. Describí el audio en el **Prompt de audio** (estilo o estado de ánimo) y definí la **Duración** en segundos.
5. El sistema genera el audio y lo mezcla automáticamente en el video.

> [!TIP]
> Para videos corporativos, la música de fondo sutil funciona mejor que efectos llamativos.
