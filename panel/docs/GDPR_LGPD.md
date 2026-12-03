# GDPR / LGPD — Checklist de cumplimiento del panel

Checklist de protección de datos personales aplicado a **este panel** (Reteia / comway-panel:
Bun + Hono + SQLite, server-rendered HTML). No es un documento genérico: cada tabla, ruta y
mecanismo citado existe en el código (`src/db.ts`, `src/gdpr.ts`, `src/gdpr-routes.ts`,
`src/compliance.ts`, `src/crypto.ts`, `src/rbac.ts`, `scripts/migrate.ts`).

- **GDPR** (Reglamento UE 2016/679): aplica si el panel trata datos de titulares en la UE.
- **LGPD** (Ley 13.709/2018, Brasil): aplica si el panel trata datos de titulares en Brasil.
- Estado automático de esta instalación: `/admin/compliance` (checks en vivo).
- Gestión operativa: `/admin/gdpr` (retención, exportaciones, eliminaciones).

> Convención: **GAP** = algo que el panel todavía no soporta o que falta configurar.
> Los GAPs se documentan acá; no están desarrollados.

---

## 1. Inventario de datos personales

Categorías reales almacenadas en la SQLite del panel (`database/panel.db`), con base legal,
finalidad, retención recomendada y mecanismo del panel que la sirve.

### 1.1 Cuentas de usuario del panel

| Tabla / columnas | Categoría | Base legal | Finalidad | Retención | Mecanismo |
|---|---|---|---|---|---|
| `users` (`username`, `email`, `password_hash`, `totp_secret`, `role`) | Identificación y credenciales | Ejecución de contrato (art. 6.1.b GDPR; art. 7.1 LGPD) | Autenticación y autorización | Vigencia de la cuenta | Export: `/admin/gdpr/exports`; baja: solicitud en `/admin/gdpr/deletions` |
| `login_attempts` (`username`, `ip_address`) | Seguridad | Interés legítimo / obligación de seguridad | Prevención de abuso y brute force | 90 días (política sembrada) | Purga manual según política |
| `twofa_factors`, `twofa_user_state`, `twofa_audit_log` | Seguridad | Interés legítimo | Segundo factor de autenticación | Vigencia de la cuenta | Se eliminan con el usuario (baja) |
| `security_events`, `security_events`-relacionadas | Seguridad | Interés legítimo | Detección de incidentes | 365 días (política sembrada) | Purga manual según política |

### 1.2 Contenido y actividad de usuarios

| Tabla / columnas | Categoría | Base legal | Finalidad | Retención | Mecanismo |
|---|---|---|---|---|---|
| `drafts`, `publications` | Contenido generado por usuario | Ejecución de contrato | Gestión de publicaciones | 5 años (política sembrada: 1825 días) | Inventario + export; borrado en cascada con baja parcial (GAP: drafts no se borran en la ejecución actual — ver §5) |
| `generation_jobs`, `research_jobs` (`user_id`, `topic`, resultados) | Historial de uso de IA | Interés legítimo | Trazabilidad de generaciones | 365 días, auto | Borrado en la ejecución de baja |
| `media_assets` (`created_by`) | Archivos subidos | Ejecución de contrato | Biblioteca de medios | 5 años | Borrado en la ejecución de baja |
| `saved_replies`, `draft_edit_locks`, `collision_locks`, `draft_cursor_positions`, `draft_field_edits` | Preferencias y colaboración | Interés legítimo | Edición colaborativa | 5 años / sesión | Borrado en la ejecución de baja |
| `user_data_exports`, `gdpr_deletion_requests` | Metadatos de ejercicio de derechos | Obligación legal (art. 5.2, 24 GDPR; art. 46 LGPD) | Prueba de atención de derechos | 7 años recomendado | Tablas propias del módulo GDPR |

### 1.3 Cuentas de redes sociales conectadas (OAuth)

| Tablas | Columnas personales | Base legal | Finalidad | Retención | Mecanismo |
|---|---|---|---|---|---|
| `linkedin_accounts`, `twitter_accounts`, `facebook_accounts`, `instagram_accounts`, `bluesky_accounts`, `tiktok_accounts`, `youtube_accounts`, `threads_accounts`, `mastodon_accounts`, `reddit_accounts`, `twitch_accounts`, `whatsapp_accounts`, `telegram_accounts`, `pinterest_accounts`, `google_business_accounts` | `name`/`handle`, `profile_url`, `linkedin_id`, `did`, `open_id`, tokens OAuth | Ejecución de contrato | Publicación y lectura en nombre del usuario | Hasta desconexión de la cuenta | Desconexión desde cada pantalla de canal (`/admin/accounts`, `/admin/twitter`, etc.); tokens encriptados at rest |

### 1.4 Datos de terceros (titulares que NO son usuarios del panel)

| Tabla / columnas | Categoría | Base legal | Finalidad | Retención | Mecanismo |
|---|---|---|---|---|---|
| `social_inbox_items` (`author_name`, `author_handle`, `content`, `raw_json`) | Datos de autores de comentarios/mentions/DMs | Interés legítimo (atención de interacciones públicas) | Bandeja de moderación | 3 años (política sembrada: 1095 días) | Archivado/borrado desde el inbox (`/admin/social/inbox`) — **GAP**: sin flujo de baja ante solicitud del titular externo (ver §5) |
| `social_inbox_replies` (`content`, `sent_by`) | Respuestas enviadas | Interés legítimo | Gestión de comunidad | Con el ítem asociado | Igual que arriba |
| `google_business_reviews`, `reviews` (`author_name`, `content`) | Reseñas de terceros | Interés legítimo | Gestión de reseñas | 3 años | Gestión desde `/admin/reviews` |
| `email_subscriptions` (`email`, `name`) | Suscriptores de reportes por email | Consentimiento / interés legítimo | Envío de reportes programados | Hasta baja | Gestión en `/admin/email` — **GAP**: doble opt-in no verificable desde el panel (ver §5) |
| `influencers` (nombre, datos de contacto del CRM) | Contactos comerciales | Interés legítimo | Gestión de influencers | Durante la relación + plazo legal | ABM en `/admin/influencers` |
| `lead_responsibles` (`name`, `email`) | Responsables internos de leads | Ejecución de contrato | Derivación de leads | Vigencia del rol | ABM de responsables |

### 1.5 Telemetría, consentimiento y auditoría

| Tabla / columnas | Categoría | Base legal | Finalidad | Retención | Mecanismo |
|---|---|---|---|---|---|
| `audit_logs` (`user_id`, `username`, `ip_address`) | Auditoría | Obligación legal | Trazabilidad de acciones administrativas | 7 años (política sembrada: 2555 días) | Anonimización automática en baja (`user_id`/`username` → NULL) |
| `cookie_consent` (`consent_id`, `ip_address`, `user_agent`, preferencias) | Consentimiento | Obligación legal (prueba de consentimiento) | Banner de cookies | 2 años recomendado | Registro vía `/api/cookie-consent`; banner `/api/cookie-banner` |
| `linkedin_analytics`, `social_metrics`, `kpi_goals`, `analytics_alerts`, métricas agregadas | Agregadas / pseudonimizadas | Interés legítimo | Reporting | 5 años | No contienen datos directamente identificativos salvo vinculación a cuentas |

---

## 2. Derechos de los titulares y dónde se atienden

| Derecho (GDPR / LGPD) | Atiende en el panel | Estado |
|---|---|---|
| Acceso (art. 15 GDPR / art. 18 LGPD) | `/admin/gdpr/exports` (JSON completo por usuario, art. 15) y `/admin/profile/gdpr` (autoservicio) | OK |
| Rectificación (art. 16 / art. 18) | Edición de usuario en `/admin/users`; email editable desde el perfil | OK |
| Supresión / olvido (art. 17 / arts. 16 y 18) | Solicitud en `/admin/gdpr/deletions` → aprobar → ejecutar (`executeDeletionRequest` borra datos personales y anonimiza `audit_logs`) | OK |
| Portabilidad (art. 20 / art. 20) | El JSON de `/admin/gdpr/exports` es estructurado y legible por máquina | OK |
| Oposición (art. 21 / art. 18) | Atención manual vía email del responsable | **GAP** (sin formulario/automatización) |
| Limitación del tratamiento (art. 18) | Atención manual (bloqueo de cuenta deshabilitándola) | **GAP** |
| Decisiones automatizadas (art. 22 / art. 20) | El panel no perfila ni decide sobre titulares | N/A documentado |
| Revocación de consentimiento de cookies | Banner de cookies + `/api/cookie-consent` | OK |
| Revocación de suscripción de reportes | `/admin/email` (baja de `email_subscriptions`) | OK |
| Titulares externos del inbox social (no usuarios) | — | **GAP** (ver §5) |

SLA recomendado de respuesta: 30 días (GDPR) / 15 días (LGPD ANPD). Registrar cada solicitud
en `gdpr_deletion_requests` o `user_data_exports` para prueba de atención.

---

## 3. Medidas técnicas existentes (verificadas en código)

- **Encriptación at rest de secretos**: `src/crypto.ts` — AES-256-GCM, clave derivada de
  `PANEL_ENCRYPTION_KEY` (SHA-256), formato `enc:`. Se usa para API keys de LLM, tokens OAuth,
  credenciales SMTP/CRM (vía `encryptSecretSafe`). *Nota: la base SQLite en sí no está cifrada.*
- **RBAC**: `src/rbac.ts` — roles, permisos granulares, incluidos `gdpr.view` y `gdpr.manage`
  (solo admins gestionan eliminaciones). Verificación de checks en `src/rbac-permissions.test.ts`.
- **Audit log**: tabla `audit_logs` (`src/rbac.ts audit()`), con IP y usuario; 7 años de retención.
- **2FA TOTP**: `src/twofa.ts` + tablas `twofa_*`.
- **Rate limiting y anti-bruteforce**: `login_attempts`, `security_events`, tests CW-163.
- **Consentimiento de cookies**: `cookie_consent` + endpoints públicos `/api/cookie-consent`.
- **Redacción de logs**: `src/logger.ts` sigue el contrato `logrecord 1.2.0` (compartido con Veneia): reemplaza por `[REDACTED]` las claves sensibles sin distinguir mayúsculas y sus variantes (`githubToken`, `db_password`), en objetos anidados y strings JSON, y enmascara secretos dentro del texto (`Bearer …`, JWT, `sk-…`, `password=…`, usuario:clave en URLs). Con `PANEL_LOG_JSON=1` emite una línea JSON por log (apagado por defecto). Tests: `src/logger.test.ts`.
- **Sanitización de exportaciones**: `sanitizeExportRows` en `src/gdpr.ts` redacta
  `password_hash`, `totp_secret`, `access_token`, `refresh_token`, `api_key`.
- **Anonimización en baja**: `executeDeletionRequest` desvincula `audit_logs` del usuario.
- **Backups**: módulo `/admin/backups` (encriptados según configuración).
- **Checks automáticos**: `src/compliance.ts`, visibles en `/admin/compliance`, testeados en
  `src/compliance.test.ts`.

---

## 4. Checklist operativa para el equipo

Configuración (una sola vez):

- [ ] Configurar `privacy_contact_email` en `/admin/app-settings` (email del responsable de
      protección de datos). Check automático: `privacy-contact`.
- [ ] Configurar `privacy_policy_url` en `/admin/app-settings`. Check: `privacy-policy-url`.
- [ ] Verificar que `PANEL_ENCRYPTION_KEY` esté definida en el `.env` (≥16 caracteres) y
      respaldada fuera del servidor. Check: `encryption-key`.
- [ ] Revisar las políticas de retención sembradas en `/admin/gdpr/retention` y ajustarlas a
      la realidad del negocio. Check: `retention-configured`.

Rutina (mensual / trimestral):

- [ ] Revisar `/admin/compliance` y resolver los GAPs que aparezcan.
- [ ] Ejecutar purga manual de tablas con `automatic_deletion = 1` (no hay job automático — GAP §5).
- [ ] Revisar solicitudes pendientes en `/admin/gdpr/deletions`.
- [ ] Verificar que el audit log siga poblándose (check `audit-active`).
- [ ] Probar un restore de backup y verificar que los secretos restauren correctamente.
- [ ] Revisar suscriptores de email y bajas en `/admin/email`.
- [ ] Actualizar este inventario cuando se agreguen tablas nuevas con datos personales.

Ante una solicitud de un titular:

1. Identificar al titular y su derecho (§2).
2. Verificar identidad (si es usuario del panel, por su sesión; si es externo, por email
   firmado o dato de contacto coincidente).
3. Ejecutar el mecanismo correspondiente (export / eliminación / rectificación).
4. Registrar la atención (tabla de solicitudes o `audit_logs`).
5. Responder con la plantilla de §6 dentro del SLA.

---

## 5. GAPs conocidos (documentados, no desarrollados)

| GAP | Impacto | Mitigación actual |
|---|---|---|
| `privacy_contact_email` / `privacy_policy_url` no vienen configurados por defecto | Titulares sin canal de contacto visible | Configurables en `/admin/app-settings`; detectado por el check automático |
| Las políticas con `automatic_deletion = 1` no tienen job ejecutor | Riesgo de retención indefinida | Purga manual mensual (checklist §4) |
| Sin flujo de baja para titulares **externos** (autores de mensajes del inbox social, reseñas) | Derechos de terceros atendidos solo a mano | Borrado manual de ítems desde el inbox |
| `drafts`/`publications` no se borran en `executeDeletionRequest` (la titularidad es indirecta) | Posible retención residual tras baja | Revisión manual del contenido del usuario dado de baja |
| Sin doble opt-in verificable para `email_subscriptions` | Consentimiento de suscriptores débil | Alta solo desde el admin; registrar origen del alta |
| Sin Registro de Actividades de Tratamiento (RoPA) dentro del panel | Art. 30 GDPR / art. 36-37 LGPD en soporte papel | Este documento + inventario de `/admin/compliance` sirven de base |
| Sin designación formal de DPO/encargado en la app | Rol institucional | Definir responsable y publicarlo en la política de privacidad |
| Oposición y limitación del tratamiento sin automatización | Atención manual | Proceso manual con SLA |
| Base SQLite sin cifrar a nivel de archivo | Acceso físico al servidor = acceso a datos | Encriptación de secretos + control de acceso al host + backups |

---

## 6. Plantilla de respuesta a titulares (español)

> **Asunto: Respuesta a su solicitud de [acceso / rectificación / supresión / portabilidad]**
>
> Estimado/a [nombre]:
>
> Recibimos su solicitud de ejercicio del derecho de [derecho] sobre sus datos personales,
> presentada el [fecha]. Conforme a la normativa de protección de datos aplicable (GDPR y/o
> LGPD), le confirmamos lo siguiente:
>
> - **Identidad del responsable**: [nombre comercial del responsable]. Contacto del
>   responsable de protección de datos: [privacy_contact_email].
> - **Resultado**: [Se atendió su solicitud / Se requiere información adicional para
>   verificar su identidad: detalle].
> - **Acciones realizadas**: [exportación entregada en formato JSON / datos rectificados /
>   datos eliminados de las siguientes categorías: cuentas, contenido, registros de acceso,
>   manteniéndose solo registros anonimizados exigidos por obligación legal].
> - **Plazo**: Su solicitud fue resuelta dentro del plazo legal ([15/30] días).
>
> Si no está conforme con la respuesta, puede reclamar ante la autoridad de control
> competente (GDPR: autoridad de su país de residencia en la UE; LGPD: ANPD, Brasil).
>
> Saludos cordiales,
> [firma]

---

*Mantenimiento: actualizar este documento junto con `src/compliance.ts`
(`PERSONAL_DATA_COUNT_TABLES`) y `src/gdpr.ts` (`PERSONAL_DATA_TABLES`,
`DEFAULT_RETENTION_POLICIES`) cada vez que cambie el schema de datos personales.*
