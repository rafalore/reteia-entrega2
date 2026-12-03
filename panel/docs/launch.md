---
title: Lanzar campaña (wizard unificado)
description: La pantalla /admin/launch concentra en un asistente de 5 pasos el diseño, los destinos (redes + blog + email), las imágenes por destino y la agenda de una campaña.
audience: internal
tags: [launch, crosspost, email, scheduler, wizard, calendar, images]
last_verified: 2026-10-21 (pendiente re-verificación)
status: verified
---
> [!INFO]
> Un solo asistente para preparar y disparar una campaña: borrador → destinos → diseño → cuándo → confirmar. Reemplaza al flujo disperso de crosspost + composer de email.

# 🚀 Lanzar campaña

La pantalla `/admin/launch` es un **wizard de 5 pasos** que toma un borrador
aprobado y lo lanza a las redes conectadas, los sitios blog y/o una campaña
de email, ahora o agendado. Es el paso **16** (el último) del orden sugerido
en `/admin/wizards`.

Relacionada: [Cross-posting unificado](/admin/docs/crosspost.md) (la pantalla
origen, aún disponible en `/admin/crosspost` para publicación inmediata).

---

## Requisitos previos

- Al menos un **borrador aprobado** (`drafts.status = 'approved'`).
- Cuentas de red activas o sitios web configurados en `/admin/websites`.
- Para email: un proveedor habilitado en la configuración de email.

---

## Los 5 pasos

1. **Borrador** — selector desplegable con los borradores disponibles y
   miniatura de su imagen principal (`hero_image`).
2. **Destinos** — tildes por cuenta de red y por sitio web; sección email
   opcional (proveedor, asunto, audiencia).
3. **Diseño** — por cada destino elegido se genera una variante con IA y se
   muestra una **tarjeta con formato de la red** (estilos propios para
   LinkedIn, X, Facebook, Instagram y blog; genérico para el resto). El texto
   se edita dentro de la tarjeta con contador de caracteres contra el máximo
   de la red. Cada destino tiene su **imagen propia**: elegir de la galería,
   subir un archivo o generarla con IA. Si no se elige, se usa la
   `hero_image` del borrador. Además, cada destino puede llevar un **video
   propio** (ver "Video" más abajo).
4. **Cuándo** — "Ahora" o fecha/hora, con un **mini-calendario embebido** que
   muestra lo ya programado (publicaciones y campañas de email) y permite
   **arrastrar** una publicación agendada a otro día para reprogramarla.
5. **Confirmar** — resumen de destinos, imágenes y agenda; al lanzar se
   muestra el resultado por destino (publicado o agendado) y del email.

---

## Qué pasa al confirmar

Por cada variante de red/blog:

- Se crea un **borrador hijo** (`createManualDraft`) con el contenido adaptado
  y, si se eligió imagen para ese destino, esa imagen como `hero_image`.
- Se crea una fila en `publications` con estado `pending` y `scheduled_at`
  normalizado a UTC naive (`YYYY-MM-DD HH:MM:SS`). El blog guarda el
  `website_id` en `account_id`.
- Si el momento es **ahora**, el publicador procesa la cola al instante; si
  es **agendado**, el tick de 60 segundos lo publica cuando corresponde. Al
  publicar, si la publicación tiene `image_path` propio, usa esa imagen en
  lugar de la del draft.

Para email se crea una campaña (`email_campaigns`) con estado `scheduled` o
se envía de inmediato según la elección; si se marcó imagen de header, se
inyecta al tope del HTML del mensaje.

---

## 🎬 Video por destino

Cada variante de destino puede llevar un **video propio** (campo
`video_path`) además de —o en lugar de— la imagen:

- En el paso **Diseño**, el widget de video sube el archivo con
  `POST /admin/media/upload` (tope **50 MB**, formatos **mp4, webm y mov**)
  y lo previsualiza antes de confirmar.
- `launchConfirmSchema` (`src/crosspost.ts`) acepta `video_path` opcional por
  variante y **rechaza con un error claro** las redes que no soportan video
  en el wizard (solo las de la allowlist interna lo admiten).
- **Instagram**: si el toggle `instagram_resumible_video` está **OFF** y el
  destino lleva video, la respuesta JSON trae un **error explícito por ese
  destino**: nunca se omite el video silenciosamente. Instagram exige
  además `image_path` **o** `video_path` en la variante (no puede ir sin
  media).
- Al publicar, una publicación con `video_path` propio usa ese video en
  lugar de la imagen del borrador.

---

## 🏢 Scoping por tenant

`GET /admin/launch` y `POST /admin/api/launch/confirm` están **filtrados por
tenant**: cada empresa ve solo sus borradores aprobados, sus cuentas de red,
sus sitios web y sus proveedores de email. Un tenant no puede lanzar sobre
recursos de otro (fail-closed).

---

## Contrato API

### `POST /admin/api/crosspost/preview`

Genera las variantes con IA (requiere borrador aprobado).

```json
{ "draft_id": 1, "networks": ["linkedin_personal", "twitter"], "website_ids": [2] }
```

→ `{ "variants": [{ "network": "twitter", "content": "...", "max_length": 280 }] }`
(título/tags solo para pinterest/youtube).

### `POST /admin/api/launch/confirm`

Confirma el lanzamiento.

```json
{
  "draft_id": 1,
  "when": "now",
  "variants": [
    { "network": "twitter", "content": "Texto", "image_path": "/generated/x.png" },
    { "network": "blog", "content": "...", "website_id": 2 },
    { "network": "instagram", "content": "...", "video_path": "/generated/reel.mp4" }
  ],
  "email": null
}
```

`when` también acepta ISO datetime (agendar). Cada variante acepta
`image_path` (imagen propia del destino) y/o `video_path` (video propio del
destino) junto a `content`; ver "Video" más abajo para las reglas por red.
Con email:

```json
"email": {
  "enabled": true, "config_id": 1, "subject": "Asunto",
  "subject_variants": "", "audience": "lista",
  "header_image": "/generated/header.png"
}
```

→ `{ "results": [{ "destination": "...", "success": true, "scheduled": true }], "email": { "success": true }, "message": "..." }`

### Calendario (reutilizado por el paso 4)

- `GET /admin/api/social/calendar?start=YYYY-MM-DD&end=YYYY-MM-DD` → items de
  publicaciones **y campañas de email agendadas** (`channel: "email"`).
- `POST /admin/api/social/calendar/:id/move` con `{ "date": "YYYY-MM-DD" }`
  reprograma una publicación (respeta el límite de publicaciones por día).

### Imágenes (reutilizados por el paso 3)

- `GET /admin/api/image-gallery` → `{ "images": ["/generated/..."] }`.
- `POST /admin/upload-image` (multipart, campo `image`) → `{ "success": true, "url": "..." }`.
- `/admin/generate-image` — generación con IA (abre en pestaña nueva).

---

## Modelo de datos (deltas CW-172/CW-173)

| Tabla | Columna | Uso |
|---|---|---|
| `publications` | `image_path TEXT` | Imagen propia de la publicación; pisa la del draft al publicar |
| `email_campaigns` | `header_image TEXT` | Imagen de header inyectada en el HTML del email |
| `publications` | `scheduled_at TEXT` | Agenda (UTC naive); la procesa el tick de 60 s |

El calendario unificado devuelve `item_kind: 'email' | 'publication'` para
distinguir campañas de publicaciones (las campañas no se pueden arrastrar).

---

## Scheduler

Un tick cada 60 segundos (`comway-panel.service`) ejecuta:

- `publishScheduledPosts()` — publica publicaciones `pending` con
  `scheduled_at <= ahora`.
- `processDueEmailCampaigns()` — envía campañas `scheduled` vencidas.

Ambos corrigen el huso: las fechas se guardan en UTC naive y se comparan
con `datetime('now')` de SQLite.

---

## Tests

- `src/launch.test.ts` — contrato del endpoint confirm (CW-172).
- `src/launch-wizard-backend.test.ts` — migración idempotente, persistencia
  de `image_path`/`header_image`, header en `renderCampaignBody`, calendario
  con email, tarjeta en `/admin/wizards` (CW-173).
- `src/launch-wizard-view.test.ts` — los 5 pasos, selects cerrados, endpoints
  del cliente y controles del calendario (CW-173).

---

## Archivos clave

- `src/views.ts` — `launchPage()` (wizard, ids estables `wiz-*`).
- `src/index.ts` — rutas `/admin/launch`, `/admin/api/launch/confirm`,
  `/admin/api/image-gallery`; tick del scheduler; tarjeta en
  `renderWizardIndexPage` (paso 16).
- `src/crosspost.ts` — `launchConfirmSchema`, `generateCrosspostVariants`.
- `src/db.ts` — `createPublication({ imagePath })`, `createEmailCampaign({ headerImage })`.
- `src/email-sender.ts` — `renderCampaignBody(draft, headerImage)`.
- `src/social-intel/calendar.ts` — `getCalendarItems` (incluye email).
- Backlog: `backlog/tasks/cw-172` y `backlog/tasks/cw-173`.
