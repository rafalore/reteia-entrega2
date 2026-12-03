---
title: Reutilizar Contenido Con IA (Repurposing)
description: El módulo de repurposing toma una fuente de contenido larga (borrador de blog, artículo, URL, PDF, imagen o video) y genera variantes de captions adaptadas a…
audience: user
tags: [guides, repurposing, reutilizar, contenido, ia]
last_verified: 2026-11-12
status: draft
---
# ♻️ Reutilizar contenido con IA (Repurposing)

El módulo de **repurposing** toma una fuente de contenido larga (borrador de blog, artículo, URL, PDF, imagen o video) y genera variantes de captions adaptadas a cada red social, con puntuación de calidad y flujo de aprobación.

## Fuentes soportadas

| Fuente | Cómo se carga | Ejemplo |
|---|---|---|
| Texto libre | Pegás el texto en el modal. | Nota de prensa, email. |
| URL | El panel extrae el contenido con `fetchUrlText`. | Artículo del blog. |
| PDF | Pegás el texto extraído. | Whitepaper, informe. |
| Imagen | Se analiza con visión y se describe. | Infografía, flyer. |
| Video | Se lee el proyecto de video y sus textos superpuestos. | Reel, tutorial. |
| Borrador de blog | Seleccionás un borrador existente. | Artículo aprobado. |

## Redes y formatos

- LinkedIn post
- X thread
- Instagram caption
- Facebook post
- Bluesky post
- YouTube description
- Threads post
- Mastodon post

## Opciones de generación

| Opción | Valores | Efecto |
|---|---|---|
| Redes | Selección múltiple | Para qué redes generar variantes. |
| Tono | Profesional, casual, ingenioso, inspirador, promocional, neutro | Alinea el estilo del texto. |
| Longitud | Corto, medio, largo | Controla extensión aproximada. |
| Proveedor LLM | Selector | Modelo usado para la generación. |

## Flujo de trabajo

1. Abrí un borrador aprobado en **Revisar y publicar → Revisar** (`/admin/review/:id`) o desde la lista de borradores.
2. Hacé clic en **Reutilizar para redes**.
3. Seleccioná la fuente, redes, tono y longitud.
4. Hacé clic en **Generar variantes**.
5. Revisá el **score de calidad** de cada variante (0-100).
6. Editá, aprobá o rechazá cada una.
7. Guardá las aprobadas como borradores hijos; se vinculan automáticamente mediante `asset_relations`.

## Score de calidad

El score evalúa:

- Longitud adecuada al formato.
- Presencia de hook/gancho en la primera oración.
- Presencia de CTA o link.
- Ausencia de metatexto ("Aquí tienes...", "Espero que te sirva").
- Cantidad de hashtags acorde a la red.

> [!TIP]
> Las variantes con score menor a 40 se descartan automáticamente; las demás se muestran para revisión humana.

## Endpoints principales

```http
POST /admin/api/repurpose/preview        → genera y puntúa variantes (sin guardar)
POST /admin/api/repurpose/save           → guarda las variantes aprobadas como borradores
POST /admin/review/:id/repurpose/generate → regenera variantes de un borrador en revisión
```

### Generar variantes (preview)

```http
POST /admin/api/repurpose/preview
Content-Type: application/json

{
  "type": "blog_draft",
  "blogDraftId": 42,
  "networks": ["linkedin_personal", "twitter", "instagram"],
  "tone": "professional",
  "length": "medium",
  "llmConfigId": 3
}
```

> [!IMPORTANT]
> El campo `type` es obligatorio y acepta `text`, `url`, `pdf`, `video`, `image` o `blog_draft` (según el tipo, va `text`, `url`, `pdfText`, `videoProjectId`, `imagePath` o `blogDraftId`).

**Respuesta**

```json
{
  "drafts": [
    {
      "network": "linkedin_personal",
      "title": "Cómo escalar tu operación",
      "content": "Descubrí las claves...",
      "score": 85
    }
  ],
  "scores": { "0": 85 }
}
```

### Guardar variantes aprobadas

```http
POST /admin/api/repurpose/save
Content-Type: application/json

{
  "sourceType": "draft",
  "sourceId": 42,
  "drafts": [
    { "network": "twitter", "title": "", "content": "Tweet 1..." }
  ]
}
```

## Relación con assets

Cada variante guardada crea un borrador hijo. La relación se registra en `asset_relations` con:

- `parent_type`: `draft`
- `parent_id`: borrador fuente
- `child_type`: `draft`
- `child_id`: borrador generado

## Permisos

- Requiere el permiso `repurpose.view` para ver el botón.
- Requiere el permiso `repurpose.create` para generar y guardar variantes como borradores.

## Troubleshooting

| Síntoma | Causa probable | Solución |
|---|---|---|
| No genera variantes | LLM no configurado o falló | Revisá proveedores LLM en **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`). |
| Score bajo en todas | Tono/longitud inadecuados para la red | Probá otro tono o longitud. |
| Variantes descartadas | Score < 40 | Editá el contenido fuente para mejorar hook/CTA. |
| No aparece el botón Reutilizar para redes | Falta permiso `repurpose.view` | Revisá roles y permisos. |

## Archivos relacionados

- `src/repurposing.ts`: lógica de generación y scoring.
- `src/repurposing-routes.ts`: rutas del wizard.
- `src/views.ts`: botón y modal en detalle de borrador.
- `src/repurposing-integration.test.ts`: tests de integración.

## Relacionado

- [[GENERATE_CONTENT]] — Generar borradores originales.
- [[REVIEW_MANAGEMENT]] — Flujo de aprobación.
- [[CONTENT_TEMPLATES]] — Biblioteca de plantillas.
