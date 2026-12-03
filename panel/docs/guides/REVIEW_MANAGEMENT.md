---
title: Review Management Dashboard
description: Dashboard unificado para gestionar reseñas de todas las redes sociales conectadas. En esta versión soporta Google Business Profile y está diseñado para…
audience: user
tags: [guides, review, management, dashboard]
last_verified: 2026-11-12
status: draft
---
# Review Management Dashboard

Dashboard unificado para gestionar reseñas de todas las redes sociales conectadas. En esta versión soporta **Google Business Profile** y está diseñado para extenderse fácilmente a otras redes.

> [!TIP]
> Hoy la integración cubre Google Business Profile; si recibís reseñas por otras redes, seguilas gestionando desde cada plataforma hasta que se sumen al dashboard.

## Características

- **Listado unificado** de reseñas con autor, rating, comentario, fecha, cuenta/ubicación, estado y respuesta actual.
- **Filtros** por red, cuenta, rating, estado, rango de fechas y búsqueda de texto.
- **Sugerencias de respuesta con IA** usando el LLM configurado y respuestas guardadas.
- **Flujo HITL**: preview y edición manual antes de enviar cualquier respuesta.
- **Sincronización manual y automática** (diaria) para cuentas Google Business activas.
- **Gestión de estados**: pendiente, respondida, ignorada, archivada.
- **RBAC y audit logs** integrados.

## Tabla de datos

La tabla unificada es `reviews`:

```sql
CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL DEFAULT 'google_business',
  account_id INTEGER NOT NULL,
  external_review_id TEXT NOT NULL,
  author_name TEXT,
  author_photo_url TEXT,
  rating INTEGER,
  comment TEXT,
  reply_text TEXT,
  replied_at TEXT,
  review_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'replied', 'ignored', 'archived')),
  raw_json TEXT NOT NULL DEFAULT '{}',
  fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(channel, account_id, external_review_id)
);
```

Índices por `channel`, `account_id`, `status`, `rating`, `review_date` y `fetched_at`.

> **Migración legacy**: si existen datos en `google_business_reviews`, `scripts/migrate.ts` los migra automáticamente a `reviews` mapeando el estado a `replied` cuando ya haya una respuesta.

## Rutas del panel

| Método | Ruta | Descripción | Permiso |
|--------|------|-------------|---------|
| GET | `/admin/reviews` | Dashboard (**Redes sociales → Reseñas**) con tabla y filtros | `reviews.view` |
| POST | `/admin/reviews/sync` | Sincronizar reseñas (todas o una cuenta) | `reviews.sync` |
| GET | `/admin/reviews/:id/reply` | Pantalla de preview/respuesta | `reviews.view` |
| POST | `/admin/reviews/:id/suggest` | Sugerir respuesta con IA | `reviews.suggest` |
| POST | `/admin/reviews/:id/reply` | Enviar respuesta (HITL) | `reviews.reply` |
| POST | `/admin/reviews/:id/status` | Cambiar estado de la reseña | `reviews.manage` |

## Módulos de código

- `src/reviews.ts`: lógica de negocio (`fetchAndSyncGoogleBusinessReviews`, `suggestReviewReply`, `sendReviewReply`).
- `src/db.ts`: tabla, interfaz `Review` y helpers (`listReviews`, `countReviews`, `getReviewById`, `updateReviewReply`, `updateReviewStatus`, `syncReviewsFromGoogleBusiness`).
- `src/views.ts`: UI (`reviewsDashboardPage`, `reviewReplyPage`).
- `src/index.ts`: rutas admin y scheduler diario.
- `src/rbac.ts`: permisos `reviews.*`.
- `src/reviews.test.ts`: tests unitarios con mocks.

## Scheduler

El servidor ejecuta sincronización automática cada 24 horas para todas las cuentas Google Business activas con `location_id`. También se ejecuta una vez al inicio en background.

```ts
setInterval(() => {
  runDailyReviewSync().catch(err => logger.error('Error en runDailyReviewSync:', err));
}, 24 * 60 * 60 * 1000);
```

## Extensión a otras redes

Para agregar un nuevo canal (por ejemplo Meta reviews):

1. Implementar `fetchXReviews` y `replyToXReview` en un módulo de conector.
2. Agregar `fetchAndSyncXReviews` en `src/reviews.ts`.
3. Incluir el canal en el selector de filtros de `src/views.ts`.
4. Extender `sendReviewReply` para manejar el nuevo `channel`.
