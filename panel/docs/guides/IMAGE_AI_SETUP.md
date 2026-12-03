---
title: Configurar IA De Imágenes
description: Hacé clic en 🧪 Probar conexión. Deberías ver una imagen de ejemplo o un mensaje de éxito.
audience: user
tags: [guides, image, ai, configurar, ia, imagenes]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Configurá el proveedor de IA que generará las imágenes. Podés empezar gratis con Pollinations.ai.

# 🖼️ Configurar IA de Imágenes

## Proveedores soportados

| Proveedor | Requiere key | Uso ideal |
|---|---|---|
| **Pollinations.ai** | ❌ No | Empezar gratis, rápido. |
| **OpenAI DALL-E** | ✅ Sí | Alta calidad. |
| **Stability AI** | ✅ Sí | Estilos artísticos. |
| **Flux** | ✅ Sí | Modelos modernos. |
| **Local (AUTOMATIC1111 / ComfyUI)** | ❌ No | Privacidad total. |

---

## 🆓 Opción A — Pollinations.ai (gratis)

1. Andá a **Configurar → Multimedia → Imágenes** (`/admin/image-configs`).
2. Completá:
   - **Nombre identificatorio:** un nombre para reconocer la config (ej: `Pollinations`).
   - **Proveedor:** `pollinations`
   - **Endpoint:** `https://image.pollinations.ai`
   - **API Key:** dejar vacío
   - **Modelo:** `flux` o `turbo`
3. Hacé clic en **Crear configuración** y después en **Test** (aparece en la fila de la config guardada).

> [!TIP]
> Pollinations es ideal para pruebas y generación rápida sin costo.

---

## 🔷 Opción B — OpenAI DALL-E

1. Obtené una key en 👉 [platform.openai.com/api-keys](https://platform.openai.com/api-keys).
2. En el panel:
   - **Proveedor:** `openai`
   - **Endpoint:** `https://api.openai.com/v1`
   - **API Key:** tu key
   - **Modelo:** `dall-e-3`

---

## 🎨 Opción C — Stability AI

1. Obtené una key en 👉 [platform.stability.ai](https://platform.stability.ai/).
2. En el panel:
   - **Proveedor:** `stability`
   - **Endpoint:** `https://api.stability.ai/v1`

---

## ✅ Probar

Hacé clic en **Test** en la fila de la configuración guardada. Deberías ver una imagen de ejemplo o un mensaje de éxito.

## ⭐ Default

Establecé una configuración como **default** para que se use automáticamente al generar imágenes.
