---
title: Hashtag Suggestions AI
description: Sistema de sugerencia inteligente de hashtags para el panel Reteia.
audience: user
tags: [guides, hashtags, hashtag, suggestions, ai]
last_verified: 2026-11-12
status: draft
---
# Hashtag Suggestions AI

Sistema de sugerencia inteligente de hashtags para el panel Reteia.

> [!TIP]
> Combiná hashtags de distintas categorías en cada post (por ejemplo `branded` + `niche` + `community`): mezclar alcance y especificidad suele rendir mejor que repetir solo tendencias.

## Resumen

El motor de hashtags recomienda etiquetas relevantes para cada post según:

- Red social objetivo
- Tema y keywords
- País / idioma
- Audiencia objetivo
- Competidores (opcional)
- Tendencias simuladas locales
- Banco de hashtags histórico

Las categorías de hashtags son:

- `branded`: hashtags de tu marca (ej: `#tumarca`).
- `niche`: hashtags verticales de tu negocio (ej: `#marketingdigital`).
- `trending`: tendencias simuladas del sector (ej: `#cybersecurity`).
- `location`: geográficos (ej: `#tu-ciudad`).
- `community`: comunidades técnicas/genéricas (ej: `#tecnologia`).

## Arquitectura

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Contenido /   │────▶│  Hashtag Engine │────▶│   hashtag_bank  │
│   borrador      │     │  (src/hashtags) │     │   (SQLite)      │
└─────────────────┘     └─────────────────┘     └─────────────────┘
                                │
                                ▼
                       ┌─────────────────┐
                       │   LLM fallback  │
                       │ (opcional)      │
                       └─────────────────┘
```

## API interna

### `suggestHashtags(input)`

```ts
interface SuggestHashtagsInput {
  content?: string;
  keywords?: string;
  network?: string;
  country?: string;
  count?: number;
  competitors?: string[];
  audience?: string;
  useLlm?: boolean;
}
```

Devuelve un array de `{ tag, category, source, score }` ordenados por relevancia para la red.

### `extractHashtagsFromContent(content)`

Detecta hashtags ya presentes en un texto.

### `scoreHashtagsForNetwork(tags, network)`

Aplica reglas de scoring específicas por red:

- LinkedIn prioriza branded y limita a 3-5 hashtags.
- Instagram permite más hashtags.
- Twitter limita a 2-3.
- WhatsApp no sugiere hashtags.

### `seedDefaultHashtags()`

Puebla el banco con hashtags base por red/categoría. Hoy no se dispara automáticamente desde ninguna pantalla: es una función disponible en `src/hashtags.ts`.

## Endpoints del panel

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/admin/hashtags` | Banco de hashtags (**Administrar → Hashtags**) con búsqueda y filtros |
| POST | `/admin/hashtags` | Crear hashtag manual |
| POST | `/admin/hashtags/suggest` | API JSON de sugerencias |
| POST | `/admin/hashtags/:id/delete` | Eliminar hashtag |
| POST | `/admin/hashtags/:id/toggle` | Activar/desactivar |

## Integración en flujos

- **Generación de contenido**: tras generar borradores, el sistema sugiere hashtags y los muestra en **Revisar y publicar → Revisar** (`/admin/review`).
- **Estado de generación**: los jobs guardan `suggestedHashtags` en sus params.
- **Editor de borradores**: **Revisar y publicar → Revisar** (`/admin/review/:id`) muestra hashtags sugeridos con botón para agregarlos al contenido.

## Permisos RBAC

- `hashtags.view`: ver banco y sugerencias.
- `hashtags.manage`: crear, editar, eliminar.

## HITL y compliance

- Las sugerencias son solo recomendaciones; el editor decide cuáles usar.
- No se publica contenido sin aprobación humana.
- Los hashtags usados se contabilizan en `usage_count` para mejorar futuras sugerencias.

## Tests

```bash
bun test src/hashtags.test.ts
```

Cubre extracción, scoring, seed, sugerencias con LLM mockeado y persistencia en DB.
