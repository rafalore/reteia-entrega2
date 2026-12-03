---
title: Configurar Generación De Imágenes
description: Configuración de imágenes en el panel
audience: public
tags: [image, configurar, generacion, imagenes]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Configurá el proveedor de IA que generará las imágenes. Podés empezar gratis con Pollinations.ai.

# 🖼️ Configurar generación de imágenes

![Configuración de imágenes en el panel](/admin/help-screenshots/image-configs.png)

## Proveedores soportados

| Proveedor | Requiere key | Uso ideal |
|---|---|---|
| **Pollinations.ai** | ❌ No | Empezar gratis, rápido. |
| **OpenAI DALL-E** | ✅ Sí | Alta calidad. |
| **Stability AI** | ✅ Sí | Estilos artísticos. |
| **Flux** | ✅ Sí | Modelos modernos. |
| **Local (A1111/Forge)** | ❌ No | Privacidad total. |

---

## 🆓 Opción A — Pollinations.ai (gratis)

1. Andá a `/admin/image-configs`.
2. Hacé clic en **Agregar config**.
3. Completá:
   - **Proveedor:** `pollinations`
   - **Endpoint:** `https://image.pollinations.ai/prompt/`
   - **API Key:** dejar vacío
   - **Modelo:** `flux` o `turbo`
4. Hacé clic en **Guardar** y **Probar**.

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
   - **Endpoint:** `https://api.stability.ai/v2beta`

---

## ✅ Probar

Hacé clic en **🧪 Probar conexión**. Deberías ver una imagen de ejemplo o un mensaje de éxito.

## ⭐ Default

Establecé una configuración como **default** para que se use automáticamente al generar imágenes.

---

## 🖼️ Generar una imagen

1. Andá a `/admin/image-configs` y asegurate de tener una config activa.
2. Andá a `/admin/generate` y elegí un formato que incluya imagen.
3. O usá el generador directo en `/admin/generate?type=image`.
4. Describí el concepto y hacé clic en **Generar**.

> [!TIP]
> Las imágenes se generan con el branding de la marca si configuraste logo y colores en `/admin/brand`.

---

## 🎨 Master prompt de imagen

El **master prompt de imagen** se antepone automáticamente a todo prompt de usuario antes de enviarlo al proveedor de IA. Así se garantiza coherencia de marca, estilo y restricciones en cada generación.

### Cómo funciona

El prompt final enviado a la IA tiene esta estructura:

```
[system master]

--- MASTER PROMPT IMAGEN ---

[master prompt de imagen]

--- PROMPT DEL USUARIO ---

[prompt del usuario / variante]
[formato recomendado para la red destino]
[referencias visuales si las hay]
```

### Variables disponibles

Podés usar estas variables en el master prompt; se reemplazan automáticamente con los datos de marca:

- `{{company_name}}`, `{{website_name}}`, `{{website_url}}`, `{{slogan}}`, `{{company_data}}`
- `{{logo_path}}`, `{{favicon_path}}`
- `{{primary_color}}`, `{{secondary_color}}`, `{{accent_color}}`, `{{text_color}}`, `{{muted_color}}`

### Dónde editarlo

- Andá a `/admin/prompts` y creá o editá un prompt de tipo **Image master**.
- O usá la pantalla dedicada `/admin/prompts/image-master`.

### Formatos por red social

Si la generación indica una red destino, el prompt incluye automáticamente la proporción recomendada:

| Red | Dimensiones |
|---|---|
| LinkedIn | 1200x627 |
| X / Twitter | 1600x900 |
| Facebook | 1200x630 |
| Instagram | 1080x1080 |
| Bluesky | 1200x628 |
| Pinterest | 1000x1500 |
| TikTok | 1080x1920 |
| Blog | 1200x675 |

> [!TIP]
> No es necesario generar múltiples variantes manualmente; con el checkbox de variantes en el generador, el panel crea automáticamente los recortes para cada red seleccionada.
