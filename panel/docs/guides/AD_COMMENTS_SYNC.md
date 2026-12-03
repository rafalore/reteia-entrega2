---
title: Ad Comments Sync
description: Sincronización de comentarios de publicidades en Meta (Facebook/Instagram Ads) y LinkedIn Ads con el inbox social de Reteia.
audience: user
tags: [guides, ad, comments, sync]
last_verified: 2026-11-12
status: draft
---
# Ad Comments Sync

Sincronización de comentarios de publicidades en Meta (Facebook/Instagram Ads) y LinkedIn Ads con el inbox social de Reteia.

> [!TIP]
> La sincronización automática viene desactivada por defecto: activá `AD_COMMENTS_SYNC_ENABLED=true` en el `.env` si querés que corra sola todos los días; sin eso podés sincronizar a mano cuando lo necesites.

## Características

- **Framework genérico de adapters**: cada red publicitaria implementa `AdCommentsAdapter` (`fetchComments` + `replyToComment`).
- **Meta Ads**: usa Facebook Graph API para listar ads de la cuenta y obtener comentarios de los posts asociados.
- **LinkedIn Ads**: intenta usar la Community Management API sobre posts patrocinados.
- **Fallback manual**: si la API falla (permisos, token, rate limit), el sistema guarda el error y permite importar comentarios mediante CSV.
- **Unificación con inbox**: cada comentario se replica como ítem de `social_inbox_items` para respuesta manual HITL.
- **OFF por defecto**: el scheduler diario solo corre si `AD_COMMENTS_SYNC_ENABLED=true`.
- **RBAC**: permisos `ad_comments.view` y `ad_comments.manage`.
- **Audit logs**: todas las acciones de creación, edición, sincronización y respuesta quedan registradas.

## Tablas

- `ad_accounts`: cuentas publicitarias configuradas (channel, ad_account_id, access_token cifrado, status, metadata, last_error).
- `ad_comments`: comentarios sincronizados o importados (external_comment_id, ad_id, post_id, author, message, status, replied_text, raw_json).

## Configuración

1. Ir a **Redes sociales → Cuentas de publicidad**.
2. Crear una cuenta:
   - **Meta Ads**: `channel = meta_ads`, `ad_account_id` puede ser `act_<ID>` o solo el número.
   - **LinkedIn Ads**: `channel = linkedin_ads`, `ad_account_id` es el ID de cuenta de ads; `network_account_id` debe ser el organization ID de LinkedIn.
3. Pegar el access token. Se cifra con `PANEL_ENCRYPTION_KEY` antes de guardarse.
4. Usar el botón **Probar** para validar la conexión.

## Variables de entorno

```bash
# Habilitar sincronización automática diaria (OFF por defecto)
AD_COMMENTS_SYNC_ENABLED=true

# Ya requerido por el panel para cifrar tokens
PANEL_ENCRYPTION_KEY=<mínimo 16 caracteres>
```

## Uso

### Inbox de comentarios de Ads

- **Redes sociales → Comentarios de publicidad**: lista de comentarios con filtros por estado, canal y cuenta.
- **Sincronizar ahora**: fuerza `syncAdComments()` para todas las cuentas activas.
- **Importar CSV**: permite subir un CSV con columnas `external_comment_id, ad_id, post_id, author_name, author_id, message, parent_id`.
- **Responder**: abre formulario HITL; al enviar se ejecuta el adapter correspondiente y se marca el comentario como `replied`.

### Scheduler

Si `AD_COMMENTS_SYNC_ENABLED=true`, al iniciar el servidor se programa un job cada 24 horas que:

1. Recorre las cuentas `ad_accounts` con `status = active`.
2. Llama al adapter correspondiente.
3. Si hay error, actualiza `status = error` y `last_error`.
4. Si hay éxito, guarda/actualiza comentarios y los replica a `social_inbox_items`.

## Permisos RBAC

- `ad_comments.view`: ver cuentas de ads, inbox de comentarios y detalles.
- `ad_comments.manage`: crear/editar/eliminar cuentas, sincronizar, responder e importar CSV.

## Errores comunes

- `Falta access_token`: la cuenta no tiene token configurado.
- `No se pudieron listar ads`: el token no tiene permisos `ads_read` / `ads_management`.
- `No se pudieron obtener comentarios`: el post no tiene comentarios visibles o el token carece de permisos de lectura.
- LinkedIn requiere permisos de Community Management (`w_member_social`, `r_organization_social`) para responder.

## Testing

```bash
bun test src/ad-comments.test.ts
```

Los tests usan los adapters mock y verifican CRUD de cuentas, sincronización, unificación con inbox, respuesta HITL e importación CSV.

## Roadmap / mejoras

- Webhooks de Meta Lead Ads / Instagram para recibir comentarios en tiempo real.
- AI reply suggestions para comentarios de ads.
- Rate-limiting y backoff exponencial por red.
- Soporte para TikTok Ads y Pinterest Ads mediante nuevos adapters.
