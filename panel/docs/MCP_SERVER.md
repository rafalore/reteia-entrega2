---
title: Servidor MCP Del Panel
description: El servidor MCP implementa un sub-app de Hono que se monta bajo el prefijo /mcp en src/index.ts (Phase 5). Expone un endpoint de salud, el listado de…
audience: internal
tags: [mcp, server, servidor, panel]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Servidor MCP (Model Context Protocol) mínimo integrado en el panel para exponer borradores, campañas, métricas y generación de contenido a asistentes externos.

# 🔌 Servidor MCP del panel

El servidor MCP implementa un sub-app de [Hono](https://hono.dev) que se monta bajo el prefijo `/mcp` en `src/index.ts` (Phase 5). Expone un endpoint de salud, el listado de herramientas y la ejecución de cada herramienta con el formato de contenido de MCP.

## Habilitar el servidor

El panel lee la clave `mcp_server_enabled` de `app_settings`:

```sql
INSERT INTO app_settings (key, value) VALUES ('mcp_server_enabled', 'true');
```

o, si ya existe:

```sql
UPDATE app_settings SET value = 'true' WHERE key = 'mcp_server_enabled';
```

Además se puede proteger el endpoint con una API key opcional vía variable de entorno:

```bash
MCP_API_KEY="clave-secreta-mcp"
```

Cuando `MCP_API_KEY` está definida, todas las peticiones deben incluir:

```
Authorization: Bearer $MCP_API_KEY
```

Las tools permitidas se controlan con `MCP_ALLOWED_TOOLS` (JSON array). Por defecto usa las 5 read-only acordadas con SgChat:

```bash
MCP_ALLOWED_TOOLS='["get_publication_status","get_recent_analytics","get_deploy_status","get_content_inventory","list_published_content"]'
```

Las tools de escritura, el puente social y `get_account_credentials` deben agregarse explícitamente.

## URL base

Si el panel está en `https://panel.ejemplo.com` y se monta el sub-app en `/mcp`, la URL base es:

```
https://panel.ejemplo.com/mcp
```

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/health` | Healthcheck: devuelve `{ ok: true }`. |
| `GET` | `/v1/tools/list` | Lista las herramientas disponibles con su `inputSchema`. |
| `POST` | `/v1/tools/call` | Ejecuta una herramienta. Body: `{ name, arguments }`. |

## Herramientas disponibles

### Read-only (default, acordadas con SgChat)

Estas son las tools que se exponen por defecto y forman parte del contrato acordado con SgChat:

- `get_publication_status` — Últimas publicaciones con filtros opcionales.
- `get_recent_analytics` — KPIs y analytics recientes.
- `get_deploy_status` — Estado de los sitios configurados para deploy.
- `get_content_inventory` — Inventario de borradores, imágenes, videos y audio.
- `list_published_content` — Contenido publicado deduplicado por borrador maestro. Devuelve `canonical_text` (versión más extensa) y las redes donde se publicó como metadata. Útil para ingestión incremental en RAG.

### Tools adicionales (requieren habilitación explícita)

El servidor también puede exponer otras tools, pero están **OFF por defecto**:

- `list_drafts` — Últimos 20 borradores.
- `list_campaigns` — Campañas editoriales.
- `get_metrics` — Rendimiento por red social.
- `create_draft` — Crea un borrador.
- `schedule_post` — Agenda una publicación.
- `generate_content` — Genera texto con el LLM configurado.
- `social_list_inbound` — Mensajes entrantes de redes sociales. Cada item incluye `message_id` con formato `channel:account_id:external_item_id` para deduplicación global.
- `social_reply` — Encola respuesta con aprobación humana (HITL).
- `get_account_credentials` — Exporta credenciales descifradas (solo para importación segura por SgChat).

> **Límite de frontera:** SgChat es el dueño de chatbot/RAG/multi-tenant/billing. Reteia es el dueño de redes sociales/publicación/scheduling/analytics. La integración por MCP es opcional y OFF-by-default.

## Co-Work: resources and proposals (GNORM CW7)

- `initialize` advertises `resources`. `resources/list` exposes `project://state/campaigns`, `project://state/proposals` and `project://state/activity` (read-only, per tenant; the owner sees every campaign).
- `resources/read {uri}` returns the live state as JSON; unknown URI = error `-32004`.
- Tool `cowork.propose {intent, action, args}`: picks the skill by `current_view`, validates the typed action and returns the `AWAITING_HUMAN_APPROVAL` proposal with the exact diff. **It writes nothing.** No MCP tool approves: a human approves in the panel (`/admin/cowork/proposals/:id/confirm`).
- Owner scope only (the SgChat tenant allowlist contract is unchanged).

## Ejemplos con curl

### Healthcheck

```bash
curl -s https://panel.ejemplo.com/mcp/health
# {"ok":true}
```

### Listar herramientas

```bash
curl -s https://panel.ejemplo.com/mcp/v1/tools/list \
  -H "Authorization: Bearer $MCP_API_KEY"
```

### Listar borradores

```bash
curl -s -X POST https://panel.ejemplo.com/mcp/v1/tools/call \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"list_drafts","arguments":{}}'
```

### Crear un borrador

```bash
curl -s -X POST https://panel.ejemplo.com/mcp/v1/tools/call \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "create_draft",
    "arguments": {
      "title": "Lanzamiento de servicio",
      "content": "Nuestra empresa amplía su oferta de conectividad...",
      "content_type": "post",
      "status": "pending"
    }
  }'
```

### Agendar una publicación

```bash
curl -s -X POST https://panel.ejemplo.com/mcp/v1/tools/call \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "schedule_post",
    "arguments": {
      "draft_id": 42,
      "channel": "linkedin_page",
      "scheduled_at": "2026-08-10T14:00:00Z"
    }
  }'
```

### Generar contenido

```bash
curl -s -X POST https://panel.ejemplo.com/mcp/v1/tools/call \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "generate_content",
    "arguments": {
      "prompt": "Escribí un post corto sobre conectividad empresarial en Argentina"
    }
  }'
```

### Listar contenido publicado (RAG ingestion)

```bash
curl -s -X POST https://panel.ejemplo.com/mcp/v1/tools/call \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "list_published_content",
    "arguments": {
      "since": "2026-08-01T00:00:00Z",
      "limit": 50
    }
  }'
```

Devuelve posts deduplicados por borrador maestro con `canonical_text` y `published_networks` como metadata. Ideal para ingestión incremental en RAG.

## Conectar desde asistentes

### Claude Desktop (Custom HTTP MCP endpoint)

```json
{
  "mcpServers": {
    "comway-panel": {
      "url": "https://panel.ejemplo.com/mcp",
      "headers": {
        "Authorization": "Bearer $MCP_API_KEY"
      }
    }
  }
}
```

### Cursor

En **Cursor Settings > MCP > Add new MCP server**:

- **Type:** `http`
- **URL:** `https://panel.ejemplo.com/mcp`
- **Headers:** `Authorization: Bearer $MCP_API_KEY`

### Kimi / otros clientes compatibles

Configurá un endpoint HTTP MCP personalizado apuntando a:

```
https://panel.ejemplo.com/mcp/v1/tools/call
```

con el header `Authorization: Bearer $MCP_API_KEY`. El cliente puede primero consultar `/v1/tools/list` para descubrir las herramientas.

## Respuesta de una herramienta

Todas las herramientas devuelven un objeto de contenido MCP:

```json
{
  "content": [
    {
      "type": "text",
      "text": "{\"id\":123}"
    }
  ]
}
```

El campo `text` contiene el resultado serializado como JSON.

## Notas de seguridad

- Usá siempre `MCP_API_KEY` en producción y HTTPS.
- La key viaja en el header `Authorization` como `Bearer <key>`.
- El servidor no implementa rate limiting propio; si es necesario, agregalo vía middleware de Hono o proxy inverso.
