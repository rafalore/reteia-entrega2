---
title: Gestión De Licencias (obsoleto)
description: El sistema de licencias del panel fue eliminado. Todas las funciones están siempre habilitadas y los planes comerciales se administran en Odoo (ABM de empresas).
audience: user
tags: [guides, license, management, gestion, licencias, obsoleto]
last_verified: 2026-11-12
status: obsolete
---
# Gestión de licencias (obsoleto)

> [!WARNING]
> Esta guía quedó obsoleta. El sistema de licencias del panel fue eliminado por completo (middleware, rutas `/admin/license`, activación por CLI, fingerprint y validación JWT).

## Qué cambió

- Todas las funciones del panel están **siempre habilitadas**: no hay licencia que activar ni que expire.
- Los planes comerciales y los tenants se administran ahora en **Odoo (ABM de empresas)**, que hace push de entitlements (`tenant.*`) hacia el panel vía MCP.
- La página `/admin/license` ya no existe (devuelve 404). Las rutas de activación, reactivación y refresh de licencia fueron eliminadas.
- `src/license.ts` quedó como un stub local que siempre reporta estado activo, sin contactar ningún servidor externo.
- El servicio standalone `license-server/` fue eliminado del repositorio; ya no queda nada que configurar.

## Migrar a un servidor nuevo

Copiá `panel/.env` y la base de datos. Ya no hay fingerprint ni licencia atada al servidor: no hace falta reactivar nada.
