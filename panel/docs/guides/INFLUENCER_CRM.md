---
title: Influencer CRM
description: Módulo de gestión de influencers y creadores para el panel Reteia.
audience: user
tags: [guides, influencer, crm]
last_verified: 2026-11-12
status: draft
---
# Influencer CRM

Módulo de gestión de influencers y creadores para el panel Reteia.

> [!TIP]
> El score de cada influencer mejora con la completitud de datos: cargá seguidores, engagement y tarifa para que el ranking te sirva para priorizar contactos.

## Funcionalidades

- ABM de influencers/creadores con datos de contacto, redes, nicho, ubicación, audiencia, tarifa y notas.
- Estados del pipeline: `prospect`, `contacted`, `negotiating`, `active`, `inactive`.
- Etiquetado y filtrado por nicho, estado y tags.
- Tracking de colaboraciones/campañas con cada influencer.
- Score simple basado en engagement, seguidores, completitud de datos y estado.
- Asociación de colaboraciones a borradores/campañas publicitarias.
- RBAC con permisos `influencers.view` e `influencers.manage`.
- Audit logs en creación, edición, eliminación y cambios de estado.

## Navegación

Menú **Redes sociales → Creadores** (`/admin/influencers`).

## Modelo de datos

### `influencers`

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | INTEGER PK | Identificador único |
| `name` | TEXT NOT NULL | Nombre del influencer |
| `email` | TEXT | Email de contacto |
| `phone` | TEXT | Teléfono |
| `niche` | TEXT | Nicho (ej: Tecnología, Moda) |
| `location` | TEXT | Ubicación |
| `followers_estimate` | INTEGER | Seguidores estimados |
| `engagement_estimate` | REAL | Engagement estimado (%) |
| `notes` | TEXT | Notas libres |
| `tags` | TEXT JSON | Etiquetas (`["latam", "micro"]`) |
| `status` | TEXT | Pipeline status |
| `social_handles` | TEXT JSON | Handles por red (`{"instagram":"@user"}`) |
| `rate_currency` | TEXT | Moneda de tarifa |
| `rate_amount` | REAL | Monto de tarifa |
| `created_by` | INTEGER FK | Usuario creador |
| `created_at` / `updated_at` | TEXT | Timestamps |

### `influencer_collaborations`

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | INTEGER PK | Identificador único |
| `influencer_id` | INTEGER FK | Influencer relacionado |
| `campaign_name` | TEXT | Nombre descriptivo de la campaña |
| `draft_id` | INTEGER FK | Borrador/campaña publicitaria vinculada |
| `status` | TEXT | `planned`, `in_progress`, `completed`, `cancelled`, `paused` |
| `deliverables` | TEXT | Entregables acordados |
| `due_date` | TEXT | Fecha de vencimiento |
| `cost` | REAL | Costo de la colaboración |
| `notes` | TEXT | Notas |

## Rutas admin

| Método | Ruta | Descripción | Permiso |
|--------|------|-------------|---------|
| GET | `/admin/influencers` | Listado con filtros | `influencers.view` |
| GET | `/admin/influencers/new` | Formulario de alta | `influencers.manage` |
| POST | `/admin/influencers` | Crear influencer | `influencers.manage` |
| GET | `/admin/influencers/:id` | Detalle y KPIs | `influencers.view` |
| GET | `/admin/influencers/:id/edit` | Formulario de edición | `influencers.manage` |
| POST | `/admin/influencers/:id` | Actualizar influencer | `influencers.manage` |
| POST | `/admin/influencers/:id/delete` | Eliminar influencer | `influencers.manage` |
| GET | `/admin/influencers/:id/collaborations` | Colaboraciones del influencer | `influencers.view` |
| POST | `/admin/influencers/:id/collaborations` | Nueva colaboración | `influencers.manage` |
| POST | `/admin/influencers/collaborations/:id/status` | Cambiar estado de colaboración | `influencers.manage` |

## Score de influencer

El score se calcula en `src/influencer-crm.ts` → `calculateInfluencerScore()`:

```
score = (engagement_estimate * 10)
      + min(log10(followers_estimate + 1) * 10, 50)
      + completitud (email, teléfono, tarifa, ubicación, tags, redes)
      * multiplicador_de_estado
```

Multiplicadores por estado:

| Estado | Multiplicador |
|--------|--------------|
| `active` | 1.2 |
| `negotiating` | 1.1 |
| `contacted` | 1.0 |
| `prospect` | 0.9 |
| `inactive` | 0.5 |

## Uso programático

```ts
import {
  createInfluencer,
  getInfluencer,
  listInfluencers,
  addCollaboration,
  calculateInfluencerScore,
} from './influencer-crm';

const influencer = createInfluencer({
  name: 'María Tech',
  niche: 'Tecnología',
  followersEstimate: 50000,
  engagementEstimate: 3.5,
  tags: ['latam', 'tech'],
  socialHandles: { instagram: '@mariatech' },
}, userId);

const detail = getInfluencer(influencer.id);
console.log(detail.score);

addCollaboration({
  influencerId: influencer.id,
  campaignName: 'Lanzamiento Q3',
  deliverables: '1 reel + 2 stories',
  cost: 300,
  dueDate: '2026-09-15',
});
```

## Tests

```bash
bun test src/influencer-crm.test.ts
```

Cobertura:

- ABM de influencers.
- Filtros por nicho, estado, búsqueda y rango de followers.
- Colaboraciones y cambios de estado.
- Cálculo de score.
- Eliminación en cascada.
- KPIs agregados.

## Convenciones

- UI en español; identificadores y nombres de tabla/columna en inglés.
- HITL por defecto: toda mutación pasa por la UI y queda auditada.
- RBAC: `influencers.view` para lectura, `influencers.manage` para escritura.
