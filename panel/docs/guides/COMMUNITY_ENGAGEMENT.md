---
title: Community Y Employee Advocacy
description: La sección Community (/admin/community) muestra el estado de todas las cuentas sociales vinculadas (LinkedIn, X, Facebook, Instagram, Bluesky, TikTok,…
audience: user
tags: [guides, community, engagement, employee, advocacy]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> `/admin/community` te da una vista unificada de todas las cuentas sociales conectadas. El módulo de **Employee Advocacy** convierte borradores aprobados en campañas para que el equipo comparta en sus redes.

# 🙋 Community y Employee Advocacy

La sección **Community** (`/admin/community`) muestra el estado de todas las cuentas sociales vinculadas (LinkedIn, X, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube, Threads, Mastodon). Desde acá podés saltar a cada red y acceder a Advocacy para activar a los empleados como amplificadores de marca.

![Community hub](/admin/help-screenshots/community.png)

## ¿Qué hace esta pantalla?

- **Hub de cuentas**: resumen visual de todas las redes conectadas.
- **Embajadores de marca** (`/admin/advocacy`): creá campañas a partir de borradores aprobados.
- **Feed del empleado** (`/advocacy`): cada colaborador ve las campañas activas y puede elegir variantes para compartir.
- **Leaderboard y shares**: seguimiento de quién comparte y cuánto.

## ¿Por qué es útil?

Aumenta el alcance orgánico sin depender solo de los canales corporativos: los empleados comparten mensajes pre-aprobados con variantes de copy generadas por IA y el panel hace el tracking.

## Requisitos previos

- Cuentas sociales activas conectadas (ver [SOCIAL_ACCOUNTS](/admin/docs/guides/SOCIAL_ACCOUNTS.md)).
- Permisos `social.view`, `advocacy.manage` y `advocacy.share`.
- Borradores en estado `approved` para usar como base de campañas.

## Paso a paso

### Ver el estado de la comunidad

1. Andá a **Redes sociales → Canales** (`/admin/community`).
2. Revisá el estado de cada red: cantidad de cuentas, posts recientes y salud.
3. Hacé clic en cualquier red para ir a su pantalla de configuración.

### Crear una campaña de advocacy

1. Andá a **Revisar y publicar → Embajadores de marca** (`/admin/advocacy`).
2. Hacé clic en **Nueva campaña**.
3. Completá:
   - **Nombre** de la campaña.
   - **Borrador base**: elegí un borrador aprobado de la lista.
   - **Instrucciones**, **ventana de publicación** (inicio/fin) y **recompensas** opcionales.
4. Guardá la campaña. El estado inicial es `active`.

### Participar como empleado

1. Cada empleado va a `/advocacy`.
2. Ve las campañas activas dentro de la ventana de publicación.
3. Selecciona una campaña, elegí las cuentas activas y pedí **generar variantes**.
4. Elige la variante que más te guste, programá fecha/hora o marcá **Compartir ahora**.

### Seguir resultados

1. Desde `/admin/advocacy`, abrí el detalle de una campaña.
2. Revisá la lista de **shares**: estado `pending`, `scheduled`, `shared` o `error`.
3. Mirá el **leaderboard** para ver los empleados con más shares.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| No aparecen campañas en el feed | La ventana de publicación aún no abrió o la campaña fue archivada. | Revisá fechas y estado. |
| "El empleado no tiene cuentas sociales" | El usuario no tiene redes conectadas o están inactivas. | Conectá al menos una cuenta desde `/admin/accounts` o la guía correspondiente. |
| "La campaña no está activa" | Se archivó o expiró. | Reactivala o creá una nueva. |
| El share queda en `error` | Falló la publicación programada. | Revisá la salud de la cuenta en `/admin/social/health`. |

## Guías relacionadas

- [SOCIAL_ACCOUNTS](/admin/docs/guides/SOCIAL_ACCOUNTS.md) — Conectar y mantener cuentas sociales.
- [EMPLOYEE_ADVOCACY](/admin/docs/guides/EMPLOYEE_ADVOCACY.md) — Documentación extendida de advocacy.
- [CAMPAIGNS](/admin/docs/guides/CAMPAIGNS.md) — Campañas editoriales orgánicas.
- [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) — Publicar contenido aprobado.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
