---
title: Actualizaciones Del Sistema
description: Reteia puede actualizarse desde el panel o por CLI, con verificación de firma y rollback automático.
audience: user
tags: [guides, updates, actualizaciones, sistema]
last_verified: 2026-11-12
status: draft
---
# Actualizaciones del sistema

Reteia puede actualizarse desde el panel o por CLI, con verificación de firma y rollback automático.

> [!TIP]
> Antes de actualizar, asegurate de tener un backup reciente: así cualquier problema se revierte en minutos.

## Pantalla de updates

Andá a `/admin/settings/updates`. Ahí se muestra:

- Versión actual instalada.
- Canal configurado (`stable`, `beta`, `edge`).
- Última versión disponible en el servidor de releases.
- Historial de jobs de update.
- Botón para forzar la búsqueda de updates.
- Botón para aplicar el update.

## Flujo de update

1. El panel consulta `/api/v1/releases` del release server.
2. Si hay una versión nueva, muestra changelog y versión.
3. Al aplicar:
   - Descarga el tarball.
   - Verifica SHA-256 y firma Ed25519.
   - Hace backup de la base de datos y archivos.
   - Ejecuta migraciones requeridas.
   - Reemplaza archivos.
   - Reinicia el servicio.
4. Si algo falla, se puede hacer rollback desde la misma pantalla.

## Release server

El ops dashboard incluye endpoints de releases:

- `GET /api/v1/releases` — listar releases activos.
- `POST /admin/ops/releases` — crear release (requiere admin).
- `GET /admin/ops/releases/:id/download` — descargar tarball.

Cada release tiene: versión, canal, changelog, URL de descarga, checksum y firma.

## Configuración

Los valores también se pueden editar desde el panel, en `/admin/server-settings` (se guardan en `app_settings` y se recargan en caliente, sin reiniciar). Como alternativa, en `.env`:

```env
RELEASE_SERVER_URL=https://ops.reteia.com
UPDATE_PUBLIC_KEY=base64-de-la-clave-publica
UPDATE_CHANNEL=stable
```

## Update manual por CLI

```bash
cd /home/claude/comway-FINAL/panel
bun run scripts/update.ts --version 1.2.3 --channel stable
```

Para rollback:

```bash
bun run scripts/update.ts --rollback
```

## Seguridad

- Solo usuarios `admin` pueden iniciar updates.
- Cada release debe estar firmado con Ed25519.
- El panel nunca aplica un release cuya firma no coincida.
- Se conserva backup automático antes de cualquier cambio.
