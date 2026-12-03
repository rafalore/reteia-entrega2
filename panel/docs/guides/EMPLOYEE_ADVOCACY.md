---
title: Employee Advocacy
description: Employee Advocacy permite que los empleados de una organización compartan contenido corporativo pre-aprobado en sus redes sociales personales, amplificando el…
audience: user
tags: [guides, employee, advocacy]
last_verified: 2026-11-12
status: draft
---
# Employee Advocacy

Employee Advocacy permite que los empleados de una organización compartan contenido corporativo pre-aprobado en sus redes sociales personales, amplificando el alcance orgánico de la marca.

> [!TIP]
> Arrancá con una campaña de prueba con un solo borrador aprobado y pocos advocates: te permite ver el flujo completo (variantes, share y leaderboard) antes de lanzarla a toda la empresa.

## Concepto

- Los administradores crean **campañas de advocacy** vinculadas a un borrador aprobado o a instrucciones libres.
- Los empleados con rol **advocate** acceden a un feed de contenido disponible.
- Cada empleado conecta o reutiliza sus cuentas sociales personales (LinkedIn, X, etc.).
- El sistema genera **variantes de copy personalizadas con IA** adaptadas a cada red.
- El empleado puede compartir inmediatamente o agendar la publicación.
- El panel registra quién compartió qué, cuándo y en qué cuenta, y muestra un **leaderboard** de advocates.

## Requisitos

- Tener al menos un borrador en estado `approved` (opcional pero recomendado).
- Tener cuentas sociales conectadas en `/admin/accounts` o redes equivalentes.
- Contar con una configuración LLM activa para las variantes de IA.

## Roles y permisos

| Permiso | Rol por defecto | Descripción |
|---------|----------------|-------------|
| `advocacy.manage` | admin | Crear, editar y archivar campañas; ver dashboard. |
| `advocacy.view` | advocate | Ver el feed de contenido disponible. |
| `advocacy.share` | advocate | Generar variantes y compartir/agendar contenido. |

El rol `advocate` se crea automáticamente con los permisos `advocacy.view` y `advocacy.share`, más `accounts.view` y `help.view`.

## Flujo para administradores

1. Ir a **Revisar y publicar → Embajadores de marca** en el menú lateral.
2. Hacer clic en **Nueva campaña**.
3. Completar:
   - **Nombre**: identificador de la campaña.
   - **Borrador aprobado**: contenido base a compartir (opcional).
   - **Instrucciones**: guía de tono, hashtags, qué mencionar o evitar.
   - **Ventana de publicación**: rango de fechas en el que los empleados pueden compartir.
   - **Recompensas**: incentivo opcional para los advocates.
4. Guardar. La campaña aparece en el dashboard con contador de shares.
5. Para cerrar una campaña, usar **Archivar** desde el listado o el detalle.

## Flujo para empleados (advocates)

1. Iniciar sesión con un usuario que tenga rol `advocate`.
2. Ir a `/advocacy` (feed de contenido disponible).
3. Seleccionar una campaña activa y hacer clic en **Compartir / agendar**.
4. Elegir la cuenta social conectada.
5. Opcional: hacer clic en **Generar variaciones con IA** para obtener copys adaptados a la red.
6. Seleccionar una variación o editar el texto manualmente.
7. Elegir:
   - **Compartir ahora**: publica inmediatamente.
   - **Agendar**: indicar fecha y hora.
8. Revisar en **Mis shares** el estado de cada publicación.

## Modelo de datos

### `advocacy_campaigns`

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | INTEGER | Clave primaria. |
| `name` | TEXT | Nombre de la campaña. |
| `draft_id` | INTEGER | Borrador aprobado de referencia (opcional). |
| `status` | TEXT | `active`, `paused`, `archived`. |
| `instructions` | TEXT | Instrucciones para los advocates. |
| `scheduled_window_start` | TEXT | Inicio de ventana de publicación (ISO). |
| `scheduled_window_end` | TEXT | Fin de ventana de publicación (ISO). |
| `rewards` | TEXT | Recompensas/incentivos. |
| `created_by` | INTEGER | Administrador que creó la campaña. |

### `advocacy_shares`

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | INTEGER | Clave primaria. |
| `campaign_id` | INTEGER | Campaña de origen. |
| `user_id` | INTEGER | Empleado que compartió. |
| `account_channel` | TEXT | Canal social (ej. `linkedin_personal`). |
| `account_id` | INTEGER | ID de la cuenta social en el canal. |
| `variant_content` | TEXT | Copy final compartido. |
| `status` | TEXT | `pending`, `scheduled`, `shared`, `error`. |
| `scheduled_at` | TEXT | Fecha de publicación programada. |
| `external_url` | TEXT | URL de la publicación externa. |
| `engagement_estimate` | INTEGER | Puntaje estimado 0-100. |
| `publication_id` | INTEGER | Publicación interna generada. |

## Scheduler

Cada 5 minutos el panel ejecuta `publishDueAdvocacyShares()`, que:

1. Busca shares en estado `scheduled` o `pending` con `scheduled_at <= now`.
2. Inserta una fila en `publications` para cada share.
3. Llama a `publishScheduledPosts()` para publicar en la red correspondiente.
4. Actualiza el share a `shared` (con URL) o `error` según el resultado.

## API / rutas

### Admin

- `GET /admin/advocacy` — dashboard.
- `GET /admin/advocacy/create` — formulario de campaña.
- `POST /admin/advocacy/create` — crear campaña.
- `GET /admin/advocacy/:id` — detalle de campaña.
- `POST /admin/advocacy/:id/archive` — archivar campaña.

### Advocate

- `GET /advocacy` — feed de campañas activas.
- `GET /advocacy/:campaign/share` — pantalla de compartir.
- `POST /advocacy/:campaign/variants` — generar variantes de IA (JSON).
- `POST /advocacy/:campaign/schedule` — agendar/compartir.
- `GET /advocacy/my-shares` — historial del empleado.

## Limitaciones y consideraciones

- La publicación real usa las mismas cuentas y conectores del panel; un empleado debe tener su cuenta personal configurada como cuenta social activa.
- El empleado puede editar la variante sugerida antes de publicar (HITL).
- Las métricas de engagement son estimaciones heurísticas; no reemplazan las métricas reales de cada red.
- Los shares agendados dependen del scheduler de 5 minutos, salvo que se elija "Compartir ahora".
