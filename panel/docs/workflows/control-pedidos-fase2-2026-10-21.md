# Workflow Fase 2 — Cierre de brechas del control del 20/10/2026

Fecha: 2026-10-21. Estado: en ejecución.
Contrato madre: `docs/workflows/control-pedidos-2026-10-20.md` (45 ítems, verificación Fase 1 completada con 8 agentes explore → catálogo de brechas abajo).

## Reglas duras (todos los agentes)

- Español rioplatense con voseo en todo texto visible de usuario.
- CERO georreferenciación de la empresa en textos (nada de "Salta", "NOA", etc.).
- NO git commit/push/reset. NO deploy GoDaddy. NO reiniciar servicios (lo hace el coordinador al cierre).
- Tests SOLO con prefijo: `NODE_ENV=test DATABASE_PATH=database/panel-test.db YOUTUBE_CLIENT_ID=test-client-id YOUTUBE_CLIENT_SECRET=test-client-secret YOUTUBE_REDIRECT_URI=http://localhost:4322/admin/youtube/callback bun test src/<archivo>.test.ts`. `bun test` pelado está PROHIBIDO (toca DB real).
- Ley anti-colisión: cada agente solo toca los archivos de su dominio. Si necesita algo ajeno → lo documenta en "INTEGRACIONES PENDIENTES" de su resumen, NO lo edita.
- `bunx tsc --noEmit`: errores en archivos ajenos se ignoran (otros agentes están trabajando); solo importan los propios.

## Cronograma

| Fase | Durada estimada | Dependencia |
|---|---|---|
| F2-A: swarm de 9 agentes coders en paralelo | ~60-90 min | contratos abajo |
| F2-B: integración (tsc + suite completa) | ~5 min | todos los agentes |
| F2-C: restart + smoke + state.json + BACKLOG | ~5 min | suite verde |
| F2-D: informe final a Rafael | — | smoke OK |

## Contratos entre agentes (rompe-dependencias)

1. **Video en Lanzar (S1)**: `launchConfirmSchema` (crosspost.ts) acepta `video_path` opcional junto a `image_path`. CORE (ruta confirm en index.ts) lo deja pasar tal cual. UI agrega el widget de video en launchPage usando `POST /admin/media/upload` (tope 50 MB, mp4/webm/mov). SOCIAL implementa la publicación. Toggle `instagram_resumable_video` OFF → error explícito en la respuesta JSON, nunca omitir silenciosamente.
2. **Validación de uploads (C1/C2)**: UP crea en `src/uploads.ts` el helper exportado `validateUpload(input: { size: number; mime: string; name: string }, kind: 'image'|'video'|'document'|'knowledge')` → `{ ok: true } | { ok: false; error: string }`. Límites: image 5 MB (png/jpg/jpeg/webp/gif), video 50 MB (mp4/webm/mov), document 10 MB (pdf/docx/xlsx/csv/txt/md), knowledge 10 MB. CORE lo consume en `POST /admin/assets` e `/admin/media/upload`.
3. **Deprecación email-providers (E1)**: CORE redirige las rutas legacy `/admin/settings/email-providers*` → `/admin/email-configs` con aviso "movido". UI retargetea el hub (views.ts:16754) y `SETTINGS_CATEGORIES` (views.ts:3839-3846) y aclara en pantalla: proveedores transaccionales = correo de trabajo del panel; Reteia Mailing/Mailchimp = marketing, se configuran en su propia sección.
4. **Tenant scoping (S3/S4)**: CORE agrega scoping por tenant a GET y confirm de `/admin/launch`, persiste `tenant_id` en los 4 callbacks OAuth de LinkedIn (index.ts:6893,6948,6973,7034,7078) y en `createLinkedInAccount` (db.ts:1046-1060).
5. **2FA (A1)**: agente 2FA toca `src/twofa.ts` + `src/security.ts` + tests nuevos. CORE toca solo las rutas de index.ts:1349-1409 (no regenerar secreto pendiente sin enrolar; trim del código en login/setup-2fa/stepup).

## Agentes y dominios de archivos exclusivos

| Agente | Brechas | Archivos exclusivos |
|---|---|---|
| UI | R1 submenús, R2 iconos, R3 hub %/glifos, R4 ayuda standalone, R6 handlers inline, tutoriales URL interna, helpLinks, C5 wiz-css, S1-UI widget video en launchPage, E1-UI retarget hub | `src/views.ts`, `public/css/config-hub.css`, `public/js/**`, `public/css/launch-wizard.css` (nuevo), tests responsive/tour/sidebar-rail |
| CORE | W1 orden/allWizards (si en src/index.ts), W2 estado error tarjeta, E1 rutas legacy, S1 ruta confirm video, S3 scoping launch, S4 OAuth tenant, G-idx rutas 2FA, H-idx assets/media handlers, models route permiso | `src/index.ts`, `src/db.ts` |
| WIZ | W1 allWizards (wizards/index.ts), W2 tarjeta estado (wizards/index.ts), W3 test real pasos sociales, W4 modelo como select, wizard email: test antes de finalizar + Reteia Mailing listado como marketing | `src/wizards/**` |
| SOCIAL | S1 backend video Instagram/Facebook, toggle sin omisión silenciosa | `src/crosspost.ts`, `src/instagram.ts`, tests asociados |
| GBIZ | Migración Google Business legacy v4 → Business Information/Performance/Account Management v1 + guía permisos | `src/google-business.ts`, `src/inbox-providers.ts` |
| 2FA | A1 trim + mensajes diferenciados + test integración login enforce ON | `src/twofa.ts`, `src/security.ts`, tests nuevos |
| UP | C1/C2 módulo validateUpload + unificación topes, C4 xlsx ingest + Drive, caps knowledge | `src/uploads.ts`, `src/image.ts`, `src/knowledge/**` |
| WEB | H1–H8 sitio Astro (í­tems 43–45) | `/home/claude/comway-FINAL/src/**`, `scripts/restructure-urls.py`, `public/img/**` (del sitio) |
| DOC | E2 guía DNS SPF/DKIM/DMARC, guía Google Business v1, doc 1:1 de cambios de Fase 2 | `panel/docs/**` |

## Decisiones pendientes del usuario (NO se desarrollan)

- **Ítem 32**: `/admin/settings/llm` con `requireOwner` bloquea a admin de tenant. Es hardening intencional (S1). Relajarlo contradice el modelo de seguridad → decide Rafael.
- **Instagram pago/boost**: hoy el boost va por Meta Ads sin pasarela propia → decide Rafael si quiere flujo de pago integrado.

## Verificación de salida (Fase 3, coordina el orquestador)

1. `bunx tsc --noEmit` → 0 errores.
2. `bun run test` (completa) → 0 fail.
3. `systemctl --user restart comway-panel.service` + smoke: health 200, login 200, `/admin/launch` 200.
4. Actualizar `state.json` + `BACKLOG.md`/`MEMORY.md` (tachar hechos, re-abrir CW-176 como resuelto).
