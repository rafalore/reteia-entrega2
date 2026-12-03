# Progreso: co-edición en tiempo real

**Fecha:** 2026-08-24  
**Estado:** completado — listo para integración por el Lead.

## Resumen

Se implementó la capa de co-edición en tiempo real sobre el sistema de collision locks existente en el panel Reteia. Permite que múltiples usuarios vean la posición del cursor y los cambios de campos de un borrador mientras editan, además de reutilizar el canal SSE de collision locks para recibir eventos de bloqueo/desbloqueo.

## Archivos creados/modificados

- `src/db.ts` — agregadas tablas `draft_cursor_positions` y `draft_field_edits`, tipos `CursorMovedEvent`/`FieldEditedEvent`, extensión de la unión `CollisionLockEvent`, helpers de DB (`upsertCursorPosition`, `listCursorPositions`, `upsertFieldEdit`, `getLatestFieldEdits`, `getLatestFieldEditByName`) y exportación de `emitCollisionLockEvent`.
- `src/coediting.ts` — lógica de negocio: `updateCursorPosition`, `listCursorPositions`, `saveFieldEdit`, `getLatestFieldEdits`, `getLatestFieldEdit`, `broadcastCoeditingEvent`.
- `src/coediting-routes.ts` — endpoints REST y SSE:
  - `POST /admin/api/coediting/cursor`
  - `POST /admin/api/coediting/field`
  - `GET /admin/api/coediting/state`
  - `GET /admin/api/coediting/stream`
  - Exporta `createCoeditingApp()` para tests.
- `src/coediting-views.ts` — módulo cliente `coeditingComposerScript()` para incluir en la vista del editor.
- `src/coediting.test.ts` — 11 tests de integración con DB real y SSE end-to-end.
- `docs/guides/COEDITING.md` — guía de usuario en español.

## Verificación

- `bunx tsc --noEmit`: limpio, sin errores.
- `bun test src/coediting.test.ts`: 11 pass, 0 fail.

Comando usado para los tests:

```bash
cd /home/claude/comway-FINAL/panel
bunx tsc --noEmit
bun test src/coediting.test.ts
```

## Notas para el Lead

- No se tocaron los archivos compartidos protegidos: `src/index.ts`, `src/views.ts`, `src/help.ts`, `src/features.ts`, `docs/guides/INDEX.md`.
- `src/coediting-routes.ts` exporta `createCoeditingApp()` listo para ser importado y montado en `src/index.ts`.
- El canal SSE reutiliza `emitCollisionLockEvent` de `src/db.ts`, por lo que los clientes reciben eventos de cursor, campo editado y lock en el mismo stream.
- Los tests de collision locks existentes (`src/collision.test.ts`) siguen pasando.
- `src/collision-integration.test.ts` falla en el test "Campaign detail collision integration" con 403 (`Esta funcionalidad no está habilitada en tu plan de licencia`). Se verificó que no está relacionado con los cambios de co-edición: la ruta `/admin/campaigns/:id` requiere permiso `posts.create` y luego el middleware de licencia bloquea la funcionalidad de campañas en el plan de test. Es un problema preexistente.
