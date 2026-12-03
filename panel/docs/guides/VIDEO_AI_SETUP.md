---
title: Configurar IA De Video
description: Documentación técnica de Reteia.
audience: user
tags: [guides, video, ai, configurar, ia]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Configurá el proveedor que convierte imágenes en video.

# 🎬 Configurar IA de Video

## Proveedores soportados

| Proveedor | Requiere key | Característica |
|---|---|---|
| **Replicate** | ✅ Sí | Fácil de usar, muchos modelos. |
| **Fal** | ✅ Sí | Rápido y escalable. |
| **Runway** | ✅ Sí | Alta calidad creativa. |
| **Local ComfyUI** | ❌ No | Privacidad y control total. |

---

## 🔵 Opción A — Replicate

1. Obtené un token en 👉 [replicate.com/account/api-tokens](https://replicate.com/account/api-tokens).
2. Andá a **Configurar → Multimedia → Configuración de video** (`/admin/video-configs`).
3. Completá:
   - **Nombre identificatorio:** un nombre para reconocer la config (ej: `Replicate SVD`).
   - **Proveedor:** `replicate`
   - **Endpoint:** `https://api.replicate.com/v1`
   - **API Key:** tu token
   - **Modelo:** `stability-ai/stable-video-diffusion`
4. Hacé clic en **Crear configuración** y después en **Test** (aparece en la fila de la config guardada) para probarla.

---

## ⚡ Opción B — Fal

1. Obtené una key en 👉 [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys).
2. En el panel:
   - **Proveedor:** `fal`
   - **Endpoint:** `https://queue.fal.run`

---

## 🎬 Generar un video

1. Andá a **Crear → Generar video** (`/admin/video`).
2. Subí la **imagen inicial**.
3. Opcionalmente subí la **imagen final** (el video hará una transición).
4. Ingresá un prompt de movimiento, por ejemplo:
   > "cámara acercándose lentamente, hojas moviéndose suavemente"
5. Seleccioná la configuración de video.
6. Hacé clic en **Generar**.
7. Esperá a que termine el job. Verás una vista previa y un enlace de descarga.

> [!TIP]
> Videos cortos (3-5 segundos) suelen generarse más rápido y con mejor calidad.
