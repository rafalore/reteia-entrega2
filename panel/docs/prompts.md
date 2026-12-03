---
title: Prompts Maestros
description: Los prompts maestros guían a la IA en todas las generaciones de contenido. Se gestionan desde /admin/prompts.
audience: internal
tags: [prompts, maestros]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Guía para gestionar los prompts maestros del panel.

# 🧩 Prompts maestros

Los prompts maestros guían a la IA en todas las generaciones de contenido. Se gestionan desde `/admin/prompts`.

---

## Tipos de prompt

| Tipo | Uso |
|---|---|
| **Texto** | Prompts generales de sistema para generación de texto. |
| **System master** | Prompt pilar que define la empresa, tono y reglas globales. |
| **Image master** | Guía para generación de imágenes (estética, colores, logos). |
| **Video master** | Guía para generación de video (transiciones, audio, estilo). |
| **Audio master** | Guía para generación de audio y música. |

> [!TIP]
> Solo puede haber un prompt activo de cada tipo maestro. Al activar uno, el anterior del mismo tipo se desactiva automáticamente.

---

## Variables disponibles

Los prompts maestros pueden incluir variables que se reemplazan automáticamente:

- `{{company_name}}` — nombre de la empresa.
- `{{website_url}}` — URL del sitio web.
- `{{website_name}}` — nombre del sitio web.
- `{{logo_path}}` / `{{logo_url}}` — ruta del logo.
- `{{primary_color}}`, `{{secondary_color}}`, `{{accent_color}}`, `{{text_color}}`, `{{muted_color}}` — colores de marca.
- `{{slogan}}` — slogan.
- `{{company_data}}` — datos de empresa.
- `{{post.title}}`, `{{post.content}}` — datos del post actual.

---

## Generar prompt desde un sitio web

En lugar de escribir el prompt desde cero, podés generarlo automáticamente a partir de cualquier sitio web:

1. Andá a `/admin/prompts` y creá un prompt nuevo o editá uno existente.
2. En la sección **Generar desde sitio web**, ingresá la URL (ej: `https://www.comway.com.ar`).
3. Seleccioná el **tipo** de prompt que querés generar.
4. Hacé clic en **Generar prompt**.
5. El sistema leerá el sitio, extraerá el contenido relevante y generará un prompt maestro editable.
6. Revisá y editá el resultado.
7. Guardá los cambios.

> [!NOTE]
> El contenido generado es una base. Siempre revisalo y ajustalo antes de guardar. El sistema no inventa datos que no estén en el sitio; dejará placeholders como `[COMPLETAR]` donde falte información.

---

## Buenas prácticas

- Mantené los prompts concisos pero completos.
- Definí claramente el tono (profesional, educado, sin lunfardo).
- Incluí el público objetivo.
- Evitá contradecir instrucciones entre distintos prompts maestros.
