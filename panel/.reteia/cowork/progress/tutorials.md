# Progreso: sistema de tutoriales en video

**Fecha:** 2026-08-24  
**Estado:** completado — listo para integración por el Lead.

## Resumen

Se implementó el sistema de tutoriales en video para el panel Reteia. Incluye almacenamiento en SQLite, CRUD administrativo, reproductor con seguimiento de progreso, wizard de onboarding y guía de usuario en español.

## Archivos creados/modificados

- `src/db.ts` — agregadas las tablas `video_tutorials` y `tutorial_progress` con índices (`idx_video_tutorials_category`, `idx_video_tutorials_active`, `idx_video_tutorials_sort`, `idx_tutorial_progress_user`, `idx_tutorial_progress_completed`).
- `src/tutorials.ts` — helpers y lógica de negocio: `createTutorial`, `getTutorial`, `listTutorials`, `updateTutorial`, `deleteTutorial`, `trackProgress`, `markCompleted`, `getUserProgress`, `getUserProgressMap`, `formatDuration`.
- `src/tutorials-routes.ts` — router Hono con rutas HTML (`/admin/tutorials`, `/admin/tutorials/:id`, `/admin/tutorials/new`, `/admin/tutorials/:id/edit`) y API JSON (`/admin/api/tutorials`, `/admin/api/tutorials/:id`, `/admin/api/tutorials/:id/progress`).
- `src/tutorials-views.ts` — vistas HTML: biblioteca en grilla, reproductor con barra de progreso y formulario admin CRUD. UI en español.
- `src/wizards/tutorials.ts` — wizard `tutorialsWizard` que sugiere tutoriales según el rol (`admin`, `editor`, `advocate`).
- `src/wizards/index.ts` — registrado `tutorialsWizard` en `allWizards` y en los re-exports.
- `src/tutorials.test.ts` — tests de integración reales (sin mock de `./db`), cubriendo helpers, rutas HTTP y wizard.
- `docs/guides/VIDEO_TUTORIALS.md` — guía de usuario y administrador en español.

## Verificación

- `bun test src/tutorials.test.ts`: **16 pass, 0 fail** (49 expect calls).
- `npx tsc --noEmit`: muestra errores preexistentes en `src/twitch-routes.ts` (4 errores de tipo `string | null` no asignable a `string | undefined`) que no están relacionados con el sistema de tutoriales. El código de tutoriales compila correctamente, como lo confirma la ejecución exitosa de los tests con Bun.
- Migración ejecutada con `bun run migrate` en entorno de test sin errores.

## Notas para el Lead

- No se tocaron los archivos compartidos protegidos: `src/index.ts`, `src/views.ts`, `src/help.ts`, `src/features.ts`, `docs/guides/INDEX.md`.
- Los comentarios de código están en inglés; la UI y la guía de usuario están en español.
- La integración con el reproductor de video usa un campo `embed_url` genérico (YouTube, Vimeo, Loom, etc.) y postea el progreso periódicamente desde el cliente.
