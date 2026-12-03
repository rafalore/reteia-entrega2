---
id: CW-172
title: 'Ventana unificada "Lanzar campaña": crosspost + email + scheduling, y procesador de campañas programadas'
status: Done
assignee: []
created_date: '2026-10-20 18:30'
labels: [crosspost, email, scheduler, ux, cw-172]
milestone: m-0
dependencies: []
ordinal: 17200
---

# Contexto

Pedido de Rafael: una sola ventana donde crear una campaña y elegir con
tilde a dónde se dispara (todas las redes del sistema + blog + email), con
opción de lanzar ahora o agendar. Al investigar se detectaron dos bugs de
fondo:

1. Las campañas de email agendadas desde el composer quedaban en
   `status='scheduled'` pero ningún proceso las enviaba nunca (las
   publicaciones de redes sí tienen su tick vía `publishScheduledPosts`).
2. Los `scheduled_at` se guardaban en formatos mixtos (ISO con `T` y ms,
   naive con espacio) y la comparación de la cola de publicaciones usaba
   `datetime('now')` (UTC naive), por lo que agendados hechos en horario
   local podían dispararse 3h tarde o nunca.

# Cambio

1. **`src/email-sender.ts`**: `processDueEmailCampaigns()` exportada
   (select `status='scheduled' AND scheduled_at IS NOT NULL`, compara en
   formato naive UTC `YYYY-MM-DD HH:MM:SS` aceptando ISO normalizándolo).
2. **`src/index.ts`**: tick cada 60s junto al de `publishScheduledPosts`
   que invoca `processDueEmailCampaigns()`.
3. **`src/db.ts`**: helper `normalizeScheduledAt()` (ISO → naive UTC) usado
   en `createPublication`. **`src/recycling.ts`**: misma normalización al
   encolar. Insert directo de publications en draft manual: igual.
4. **Rama blog de `publishScheduledPosts`**: si la publication tiene
   `account_id` lo trata como `website_id` y publica con
   `publishBlogToWebsite` (antes siempre iba al blog default; compatible
   con filas viejas sin `account_id`).
5. **Rutas nuevas**: `GET /admin/launch` (borradores aprobados, destinos
   crosspost, configs email habilitadas, permiso `posts.publish`) y
   `POST /admin/api/launch/confirm` (schema `launchConfirmSchema`: valida
   borrador aprobado, `when` = 'now' o ISO futuro, límite de licencia
   posts_per_month; por variante crea borrador hijo + publication pending
   con la agenda — mismo patrón que recycling —; blog guarda website_id en
   `account_id`; si es "ahora" dispara `publishScheduledPosts()`; email
   opcional con audiencia parseada + `createEmailCampaign` +
   `sendCampaign`/`scheduleCampaign`; audit `launch`).
6. **`src/views.ts`**: `launchPage()` — misma UX de previews editables del
   crosspost (reutiliza `POST /admin/api/crosspost/preview`), más card de
   Email (selector desplegable de proveedores habilitados — regla: nunca
   tipeo libre para opciones cerradas —, asunto, variantes, audiencia),
   sección "¿Cuándo?" (radio Ahora/Agendar + fecha/hora), preselección por
   query `?draft_id&dest=` (mismo formato que produce el composer). Nav:
   ítem "Lanzar" en Revisar. Redirect del composer de email apunta a
   `/admin/launch?...` en vez de `/admin/crosspost?...`.
7. **`src/crosspost.ts`**: `launchConfirmSchema` (variantes default [],
   `when`, bloque email nullable default null).

# Verificación

- `src/launch.test.ts` (nuevo, 13 tests): render de launchPage (grupos de
  destinos, selector cerrado de proveedores email, aviso sin proveedores,
  controles de agenda), schema (acepta válido, rechaza vacío/sin
  `when`/contenido vacío/email incompleto, normaliza `config_id`),
  `processDueEmailCampaigns` (vencida con proveedor deshabilitado →
  `error`, futura queda `scheduled`, no-scheduled ignorada).
- `bun test src/launch.test.ts src/email-sender.test.ts
  src/crosspost.test.ts src/test-state.test.ts` → 45 pass.
- Drift: `test-state.test.ts` total 242→243; `launch` registrado en
  sector `social` de `scripts/test-sectors.ts` (tests + sourcePrefixes).
- `bun run build` → exit 0. Servicio reiniciado, activo,
  `/admin/login` → 200, `/admin/launch` → 302 a login sin sesión (ruta
  existe y exige auth).

# Notas

- Las vistas previas de redes reutilizan el endpoint existente
  `/admin/api/crosspost/preview` (mismo payload zod); no se duplicó
  endpoint de preview.
- Email-only (sin destinos de redes) está soportado: salta la generación
  de variantes y lanza solo la campaña.
