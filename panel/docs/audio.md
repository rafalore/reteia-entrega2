---
title: Configurar Generación De Audio
description: Configuración de audio en el panel
audience: public
tags: [audio, configurar, generacion]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Configurá el proveedor de audio para agregar música, efectos de sonido o voice-over a tus videos.

# 🔊 Configurar generación de audio

![Configuración de audio en el panel](/admin/help-screenshots/audio-configs.png)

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
2. Andá a `/admin/audio-configs`.
3. Completá:
   - **Proveedor:** `elevenlabs`
   - **Endpoint:** `https://api.elevenlabs.io/v1`
   - **API Key:** tu key
   - **Modelo:** `eleven_multilingual_v2`
4. Hacé clic en **Guardar** y **Probar**.

---

## 🎵 Opción B — Suno

1. Obtené acceso en 👉 [suno.com](https://suno.com/).
2. En el panel:
   - **Proveedor:** `suno`
   - Endpoint según documentación oficial.

---

## 🎬 Usar audio en un video

1. Andá a `/admin/video`.
2. Antes de generar, habilitá **Agregar audio**.
3. Seleccioná la configuración de audio.
4. Elegí el tipo:
   - 🎵 Música de fondo
   - 🔊 Efectos de sonido
   - 🗣️ Voice-over
5. Describí el estado de ánimo o estilo.
6. El sistema genera el audio y lo mezcla automáticamente en el video.

> [!TIP]
> Para videos corporativos, la música de fondo sutil funciona mejor que efectos llamativos.
