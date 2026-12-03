---
title: Casos De Éxito Y Testimonios
description: El módulo de casos de éxito permite gestionar casos de cliente y testimonios desde el panel y mostrarlos en la landing de Reteia. Reemplaza los logos y nombres…
audience: user
tags: [guides, case, studies, casos, exito, testimonios]
last_verified: 2026-11-12
status: draft
---
# 🏆 Casos de éxito y testimonios

El módulo de **casos de éxito** permite gestionar casos de cliente y testimonios desde el panel y mostrarlos en la landing de Reteia. Reemplaza los logos y nombres de clientes de relleno por contenido real.

> [!TIP]
> Usá el campo `featured` para controlar qué casos aparecen en la landing: solo los marcados se muestran, así que reservalo para tus mejores resultados.

## Tabla `case_studies`

| Campo | Tipo | Descripción |
|---|---|---|
| `id` | INTEGER | Clave primaria. |
| `title` | TEXT | Título del caso. |
| `client_name` | TEXT | Nombre del cliente. |
| `industry` | TEXT | Industria o rubro. |
| `challenge` | TEXT | Desafío que tenía el cliente. |
| `solution` | TEXT | Solución implementada con Reteia. |
| `results_json` | TEXT | Resultados medibles (JSON array de métricas). |
| `quote` | TEXT | Testimonio o cita del cliente. |
| `author` / `role` | TEXT | Autor y rol del testimonio. |
| `logo_url` | TEXT | Ruta del logo en la biblioteca de assets. |
| `featured` | INTEGER | 1 si se muestra en la landing. |
| `country` | TEXT | `ar`, `py` o `both`. |
| `created_at` / `updated_at` | TEXT | Timestamps. |

## Flujo de trabajo

1. Andá a **Marketing → Casos de éxito** (`/admin/marketing/case-studies`).
2. Hacé clic en **Nuevo caso de estudio**.
3. Completá título, cliente, industria, desafío, solución y resultados.
4. Agregá el testimonio (`quote`, con `author` y `role` opcionales) y el `logo_url`.
5. Marcá **Destacado** si querés que aparezca en la landing.
6. Guardá y revisá la sección de casos de éxito en `/reteia`.

## Landing de Reteia

- Los casos destacados se renderizan en `src/pages/reteia.astro` (o un partial importado).
- Si no hay casos destacados, la sección "Casos de éxito" se oculta automáticamente para no mostrar contenido de relleno.
- Cada tarjeta muestra: logo, cliente, industria, desafío, solución, resultados y quote.

### Testimonios de ejemplo (CW-17)

- La sección **Testimonios** de la landing (`/reteia` y `/reteia/en`) tiene un *fallback* de datos: si el panel no está disponible durante el build o no hay casos destacados, se muestran los drafts de `src/data/reteia-case-studies.ts` (repo del sitio, no del panel).
- Esos drafts (`draft: true`) son contenido de ejemplo de rubros variados (agencia, e-commerce, salud, real estate) — **nunca telco/ISP**: Reteia es un producto genérico multi-tenant. Mientras `draft` sea `true`, la tarjeta muestra un badge "Ejemplo"/"Example".
- **Prioridad en build:** casos destacados del panel (`GET /api/case-studies`) > drafts del data file. Al cargar casos reales y destacados en el panel, los drafts dejan de renderizarse.
- Para editar un testimonio de ejemplo: cambiá los campos en `src/data/reteia-case-studies.ts` y poné `draft: false` (o borralo y cargá el caso real desde el panel).

## Cómo se administra (pantallas del panel)

El alta y la edición se hacen con formularios web, no con una API REST:

```text
GET  /admin/marketing/case-studies        → lista los casos cargados
GET  /admin/marketing/case-studies/new    → formulario de alta
POST /admin/marketing/case-studies        → crea el caso (envío del formulario)
GET  /admin/marketing/case-studies/:id/edit   → formulario de edición
POST /admin/marketing/case-studies/:id/edit   → guarda cambios
POST /admin/marketing/case-studies/:id/delete → elimina el caso
```

Para crear un caso: andá a **Marketing → Casos de éxito** (`/admin/marketing/case-studies`), hacé clic en **Nuevo** y completá los campos (título, cliente, industria, desafío, solución, resultados, cita, logo y si va destacado).

## API pública (solo lectura)

Estos endpoints devuelven JSON y no requieren login (la landing los consume para mostrar la sección de clientes):

```http
GET /api/case-studies            → casos destacados (acepta ?country=<código> y ?limit=<n>)
GET /api/case-studies/:id        → un caso puntual
```

**Respuesta de ejemplo** (`GET /api/case-studies`):

```json
{
  "caseStudies": [
    {
      "id": 1,
      "title": "Doble de engagement en 90 días",
      "clientName": "Acme S.A.",
      "industry": "Tecnología B2B",
      "challenge": "Falta de consistencia en redes sociales.",
      "solution": "Calendario editorial + generación con IA + aprobación multinivel.",
      "results": ["+120% interacciones", "40% menos tiempo de producción"],
      "quote": "Nos permitió escalar sin aumentar el equipo.",
      "author": null,
      "role": null,
      "logoUrl": "/brand/acme-logo.webp",
      "country": null
    }
  ]
}
```

> [!IMPORTANT]
> No existe `POST /admin/marketing/api/case-studies` ni `/api/public/case-studies/featured`: la alta es por formulario y el listado público es `GET /api/case-studies` (que ya devuelve solo los destacados).

## Reemplazo de social proof de relleno

- Si la tabla `case_studies` está vacía o no tiene `featured = true`, la landing oculta la sección de clientes/logos falsos.
- Una vez cargados casos reales, la sección aparece automáticamente.

## Permisos

- Requiere permiso `case_studies.view` para listar y ver.
- Requiere permiso `case_studies.manage` para crear, editar y eliminar.

## Troubleshooting

| Síntoma | Causa probable | Solución |
|---|---|---|
| No aparece en la landing | Ningún caso está marcado como `featured` | Marcá al menos uno como destacado. |
| Logo roto | Ruta del asset incorrecta | Subí el logo a `/admin/assets` y copiá la ruta correcta. |
| No puedo crear/editar | Falta permiso `case_studies.manage` | Revisá roles y permisos. |
| Sección "Casos de éxito" oculta | Tabla sin registros destacados | Cargá casos reales o dejá la sección oculta; la sección "Testimonios" muestra drafts de ejemplo en su lugar. |

## Archivos relacionados

- `src/case-studies.ts`: helpers CRUD y validación.
- `src/case-studies-routes.ts`: rutas ABM y API pública.
- `src/views.ts`: UI de administración.
- `src/pages/reteia.astro`: sección de la landing.
- `src/data/reteia-case-studies.ts`: drafts de testimonios (fallback del sitio cuando el panel no devuelve casos).
- `src/case-studies.test.ts`: tests unitarios.

## Relacionado

- [BRAND_SETUP](/admin/docs/guides/BRAND_SETUP.md) — Configuración de marca.
- [DEPLOY](/admin/docs/guides/DEPLOY.md) — Publicar cambios de la landing.
- [Biblioteca de logos e imágenes](/admin/docs/guides/MEDIA_UPLOAD.md) — Gestión de activos visuales.
