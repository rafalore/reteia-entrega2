---
title: Configurar Generación De Video
description: Configuración de video en el panel
audience: public
tags: [video, configurar, generacion]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Configurá el proveedor que convierte imágenes en video.

# 🎬 Configurar generación de video

![Configuración de video en el panel](/admin/help-screenshots/video-configs.png)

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
2. Andá a `/admin/video-configs`.
3. Completá:
   - **Proveedor:** `replicate`
   - **Endpoint:** `https://api.replicate.com/v1`
   - **API Key:** tu token
   - **Modelo:** `stability-ai/stable-video-diffusion`
4. Hacé clic en **Guardar** y **Probar**.

---

## ⚡ Opción B — Fal

1. Obtené una key en 👉 [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys).
2. En el panel:
   - **Proveedor:** `fal`
   - **Endpoint:** `https://fal.run`

---

## 🎬 Generar un video

1. Andá a `/admin/video`.
2. Subí la **imagen inicial**.
3. Opcionalmente subí la **imagen final** (el video hará una transición).
4. Ingresá un prompt de movimiento, por ejemplo:
   > "cámara acercándose lentamente, hojas moviéndose suavemente"
5. Seleccioná la configuración de video.
6. Hacé clic en **Generar**.
7. Esperá a que termine el job. Verás una vista previa y un enlace de descarga.

> [!TIP]
> Videos cortos (3-5 segundos) suelen generarse más rápido y con mejor calidad.

---

## 🎬 Master prompt de video

El **master prompt de video** se antepone automáticamente al prompt de movimiento del usuario. Esto asegura que todos los videos respeten la identidad de marca, duración, estilo y restricciones definidas.

### Cómo funciona

El prompt final enviado al proveedor de video tiene esta estructura:

```
[system master]

--- MASTER PROMPT VIDEO ---

[master prompt de video]

--- PROMPT DEL USUARIO ---

[prompt de movimiento del usuario]
```

### Variables disponibles

Podés usar estas variables en el master prompt; se reemplazan automáticamente:

- `{{company_name}}`, `{{website_name}}`, `{{website_url}}`, `{{slogan}}`, `{{company_data}}`
- `{{logo_path}}`, `{{favicon_path}}`
- `{{primary_color}}`, `{{secondary_color}}`, `{{accent_color}}`, `{{text_color}}`, `{{muted_color}}`
- `{{post.title}}`, `{{post.content}}` (cuando el video se genera desde un borrador)

### Dónde editarlo

Andá a `/admin/prompts`, creá o editá un prompt de tipo **Video master** y guardalo. A partir de ese momento, todas las generaciones de video lo usarán.
