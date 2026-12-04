---
title: Conectar SgChat Por MCP
description: Esta guía explica paso a paso cómo conectar SgChat al panel de Reteia mediante el Model Context Protocol (MCP). La integración es opcional y está desactivada…
audience: user
tags: [guides, mcp, sgchat, conectar]
last_verified: 2026-11-12
status: draft
---
# 🔌 Conectar SgChat por MCP

Esta guía explica paso a paso cómo conectar **SgChat** al panel de Reteia mediante el **Model Context Protocol (MCP)**. La integración es **opcional y está desactivada por defecto** (OFF-by-default): cada sistema puede funcionar de forma independiente.

> [!TIP]
> Si no vas a usar SgChat, no necesitás configurar nada: el panel funciona completo sin esta integración.

## ¿Qué es MCP y qué permite?

MCP (Model Context Protocol) es un protocolo por el cual un asistente de IA externo puede llamar a funciones controladas de otro sistema. En este caso, SgChat se conecta al panel Reteia y solo puede ejecutar las herramientas que vos permitas explícitamente.

**Lo que SgChat puede hacer cuando se habilita:**

- Consultar estado de publicaciones, analytics, deploy y contenido publicado.
- Leer mensajes entrantes de redes sociales (comentarios, menciones, DMs) con `social_list_inbound`.
- Encolar respuestas con `social_reply` para que un humano las apruebe antes de publicar.
- Consumir la salida de guardrails con `guard_check` (opcional).

**Lo que SgChat NO hace directamente:**

- No publica contenido en tus cuentas sin aprobación (salvo que actives auto-reply explícitamente por red).
- No almacena los tokens OAuth de tus cuentas sociales a menos que le exportes las credenciales mediante `get_account_credentials` (desactivado por defecto).

## Antes de empezar

- Tenés acceso de administrador al panel Reteia (`/admin`).
- Tenés acceso a la configuración de servidores MCP en SgChat.
- Ambos sistemas se ven en red (SgChat puede llegar al `PANEL_URL` de Reteia).
- Entendés la división de dominios:
  - **Reteia**: redes sociales, publicación, scheduling, analytics, contenido, credenciales OAuth, HITL/approval.
  - **SgChat**: IA/LLM/router, RAG, guardrails, chatbot omnicanal, multi-tenant, billing.

## 1. Habilitar el servidor MCP en Reteia

1. Iniciá sesión en el panel y andá a **Seguridad → Conexión con SgChat** (`/admin/settings/mcp`).
2. Marcá la opción **Habilitar conexión con SgChat**.
3. Guardá los cambios.

El servidor se monta automáticamente bajo `/mcp` sin necesidad de reiniciar. La URL base será:

```text
https://<tu-panel>/mcp
```

Por ejemplo, en la infraestructura local acordada:

```text
{PANEL_URL}/mcp
```

## 2. Generar la API key

1. En la misma pantalla **Conexión con SgChat**, hacé clic en **Generar nueva key**.
2. El panel muestra la key **una sola vez** en un mensaje verde. Copiala inmediatamente.
3. Pegala en el almacén de secretos cifrado de SgChat (no en texto plano, ni en documentos compartidos).

> ⚠️ Si regenerás la key, los clientes que usen la key anterior dejarán de funcionar. Rotá la key si sospechás que pudo filtrarse.

## 3. Configurar las herramientas permitidas (allowlist)

El panel expone 21 herramientas MCP, pero solo deben estar habilitadas las que SgChat necesite. La lista se define en el campo **Herramientas permitidas** de la pantalla Conexión con SgChat, una por línea.

### Contrato acordado con SgChat — lectura (ON por defecto)

Estas herramientas son de solo lectura y forman el contrato base con SgChat:

- `get_publication_status` — publicaciones recientes con estado, canal y fecha.
- `get_recent_analytics` — KPIs y analytics de los últimos días.
- `get_deploy_status` — estado de los sitios configurados para deploy.
- `get_content_inventory` — inventario de borradores, imágenes, videos y audio.
- `list_published_content` — contenido publicado deduplicado por borrador maestro, para ingestión en RAG.

### Puente social (OFF por defecto)

Habilitá estas tools solo cuando ambos lados confirmen que quieren probar la integración end-to-end, empezando siempre por modo DRY-RUN:

- `social_list_inbound` — lista mensajes entrantes.
- `social_reply` — encola respuestas para aprobación humana (HITL).

### Otras herramientas (OFF por defecto)

- `list_drafts`, `create_draft`, `schedule_post` — gestión de borradores y publicaciones.
- `generate_content` — genera texto con el LLM de Reteia.
- `get_metrics`, `list_campaigns` — métricas y campañas.
- `get_account_credentials` — exporta tokens descifrados (uso especial, requiere supervisión).
- `guard_check` — ejecuta los guardrails de Reteia sobre un prompt.

### Herramientas de administración de tenants (OFF por defecto)

- `accounts.list`, `accounts.test` — cuentas sociales del tenant con estado de conexión.
- `entitlements.get` — flags y topes del plan del tenant.
- `tenant.enable`, `tenant.set_plan`, `tenant.suspend` — administración del tenant (uso operativo interno, scope owner): solo **proponen** (HITL, `AWAITING_HUMAN_APPROVAL` con diff exacto); un humano las aplica en `/admin/cowork`.

> **Regla de frontera:** SgChat es dueño del chatbot/RAG/guardrails. Reteia es dueño de la publicación/scheduling/analytics/contenido. Delegá la generación de respuestas conversacionales en SgChat, no en las tools de escritura de Reteia, salvo que el flujo de negocio lo exija explícitamente.

## 4. Conectar SgChat

En la configuración de servidores MCP **de SgChat** (su propio panel de administración, `/admin/connections` o la pantalla equivalente), agregá un servidor con estos datos:

| Campo | Valor |
|---|---|
| Nombre | `reteia` (u otro identificador por tenant) |
| URL base | `https://<tu-panel>/mcp` o `{PANEL_URL}/mcp` |
| Path MCP | `/v1` |
| Auth header | `Authorization: Bearer <tu-api-key>` |
| Header alternativo | `X-Api-Key: <tu-api-key>` (Reteia lo acepta también) |

Reteia expone los métodos:

- `POST /mcp/v1/initialize`
- `POST /mcp/v1/tools/list`
- `POST /mcp/v1/tools/call`

También acepta `POST /mcp/v1` con body `{"method":"initialize"}` para compatibilidad con clientes JSON-RPC-style.

## 5. Configurar el gate HITL (human-in-the-loop)

Por defecto, **todas las respuestas salientes requieren aprobación humana**. Esto se llama gate HITL y es el mecanismo de seguridad principal del puente social.

### Modo manual vs automático por red

1. Andá a **Seguridad → Conexión con SgChat**.
2. En la sección **Automatización SgChat por red**, marcá los canales que permitirán respuesta automática.
3. Guardá.

Canales disponibles: LinkedIn, X / Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube, Threads, Mastodon y WhatsApp.

### Comportamiento según el modo

| Modo del canal | `social_reply` sin `auto_approve` | `social_reply` con `auto_approve=true` |
|---|---|---|
| **Manual (OFF)** | Encola `pending_approval`. El humano aprueba/edita/publica en el panel. | Rechazado con error: el canal no tiene auto-reply habilitado. |
| **Automático (ON)** | Encola `pending_approval` (comportamiento por defecto seguro). | La respuesta se marca `approved`. Google Business se envía directamente si hay conector; otras redes quedan `pending_manual` hasta tener conector de envío. |

> **Regla HITL:** El toggle de automatización solo lo puede cambiar un administrador. Todo canal empieza en modo manual. La activación real sobre cuentas reales requiere un **go humano explícito** por parte del administrador.

## 6. Configurar el webhook de entrada

Para que SgChat empuje mensajes entrantes en tiempo real hacia Reteia, usá el webhook:

```text
POST https://<tu-panel>/webhooks/reteia/inbound
```

### Configurar el secreto compartido

1. En **Seguridad → Conexión con SgChat**, completá el campo **Webhook secret (Reteia/SgChat)**.
2. Guardá. El secreto se almacena cifrado en la base de datos.
3. Copiá el mismo secreto en la configuración de SgChat.

### Headers del webhook

```http
Content-Type: application/json
X-Reteia-Signature: <hmac-sha256-hex-del-body>
```

La firma se calcula sobre el body raw:

```ts
import { createHmac } from 'crypto';
const signature = createHmac('sha256', secret).update(rawBody).digest('hex');
```

### Body del webhook

```json
{
  "items": [
    {
      "channel": "linkedin",
      "account_id": 1,
      "external_item_id": "abc123",
      "message_id": "linkedin:1:abc123",
      "item_type": "comment",
      "author_name": "María López",
      "author_handle": "@marialopez",
      "content": "¿Tienen servicio en Córdoba?",
      "url": "https://www.linkedin.com/comment/abc123",
      "ts": "2026-08-14T10:30:00Z",
      "raw_json": "{}"
    }
  ]
}
```

Campos:

- `channel` (obligatorio): red social. Valores posibles: `linkedin`, `linkedin_personal`, `linkedin_page`, `linkedin_community`, `twitter`, `facebook_page`, `instagram`, `bluesky`, `tiktok`, `pinterest`, `blog`, `telegram`, `youtube`, `google_business`, `threads`, `mastodon`, `whatsapp`.
- `account_id` (obligatorio): ID interno de la cuenta en Reteia.
- `external_item_id` (obligatorio): ID del mensaje en la red social.
- `message_id` (opcional): si no se envía, Reteia lo genera como `channel:account_id:external_item_id`.
- `item_type`: `comment`, `mention`, `dm`, `review`. Por defecto `comment`.
- `author_name`, `author_handle`, `content`, `url`, `ts`, `raw_json`: opcionales pero recomendados.

### Respuesta del webhook

```json
{
  "ok": true,
  "processed": 1,
  "items": [
    {
      "id": 987,
      "message_id": "linkedin:1:abc123",
      "external_id": "abc123",
      "channel": "linkedin"
    }
  ]
}
```

### Deduplicación

Reteia identifica cada mensaje entrante por la tupla `(channel, account_id, external_item_id)`. Si llega un mensaje con los mismos valores, se actualiza el existente (upsert) y no se crea uno nuevo. La clave global de deduplicación es `channel:account_id:external_item_id`.

> **Regla de frontera:** una cuenta social conectada a Reteia no debe conectarse también al canal nativo de SgChat (Meta/Telegram), porque eso generaría doble ingesta desde el origen.

## 7. Probar la conexión

### 7.1. Probar desde SgChat

1. Guardá la configuración del servidor MCP en SgChat.
2. Hacé clic en **Descubrir tools** o **Test**.
3. SgChat llamará a `POST /mcp/v1/tools/list` con la key configurada.
4. Si la lista devuelve las herramientas esperadas, la conexión está OK.

### 7.2. Probar con curl

**Inicializar:**

```bash
curl -s -X POST {PANEL_URL}/mcp/v1/initialize \
  -H "Authorization: Bearer <tu-api-key>" \
  -H "Content-Type: application/json" \
  -d '{}'
```

Respuesta esperada:

```json
{
  "result": {
    "protocol": "reteia-mcp-v1",
    "version": "1.0.0",
    "serverInfo": { "name": "reteia-mcp", "vendor": "comway" },
    "capabilities": ["tools/list", "tools/call"]
  }
}
```

**Listar tools:**

```bash
curl -s -X POST {PANEL_URL}/mcp/v1/tools/list \
  -H "Authorization: Bearer <tu-api-key>" \
  -H "Content-Type: application/json"
```

**Llamar una tool de lectura:**

```bash
curl -s -X POST {PANEL_URL}/mcp/v1/tools/call \
  -H "Authorization: Bearer <tu-api-key>" \
  -H "Content-Type: application/json" \
  -d '{"name":"get_recent_analytics","arguments":{"days":7}}'
```

**Llamar `social_list_inbound` (requiere que esté en la allowlist):**

```bash
curl -s -X POST {PANEL_URL}/mcp/v1/tools/call \
  -H "Authorization: Bearer <tu-api-key>" \
  -H "Content-Type: application/json" \
  -d '{"name":"social_list_inbound","arguments":{"channel":"linkedin","status":"unread","limit":10}}'
```

**Encolar una respuesta HITL:**

```bash
curl -s -X POST {PANEL_URL}/mcp/v1/tools/call \
  -H "Authorization: Bearer <tu-api-key>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "social_reply",
    "arguments": {
      "platform": "linkedin",
      "target_id": 987,
      "text": "Sí, tenemos cobertura en Córdoba. ¿Te gustaría que un asesor se comunique?"
    }
  }'
```

Respuesta esperada (modo HITL):

```json
{
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"ok\":true,\"reply_id\":42,\"status\":\"pending_approval\",\"posted\":false,\"pending_manual\":true,\"note\":\"Respuesta de SgChat encolada como pending_approval. El humano la aprueba/edita/publica en el panel de Reteia.\"}"
      }
    ],
    "isError": false
  }
}
```

### 7.3. Probar el webhook

```bash
SECRET="<tu-secreto-webhook>"
BODY='{"items":[{"channel":"twitter","account_id":1,"external_item_id":"test-1","item_type":"comment","author_name":"Test","author_handle":"@test","content":"Hola","url":"https://x.com/test"}]}'
SIG=$(echo -n "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/^.* //')

curl -s -X POST {PANEL_URL}/webhooks/reteia/inbound \
  -H "Content-Type: application/json" \
  -H "X-Reteia-Signature: $SIG" \
  -d "$BODY"
```

## 8. Ingesta de contenido publicado para RAG

`list_published_content` permite que SgChat alimente su RAG con todo lo que publicaste.

**Reglas de deduplicación:**

- Un mismo borrador publicado a varias redes devuelve **una sola fila**.
- `post_id` y `draft_id` son el mismo valor; SgChat puede dedupificar por cualquiera de los dos.
- `canonical_text` es la versión más extensa del contenido (el borrador maestro). SgChat debe embeber este texto, no las variantes resumidas por red.
- `published_networks` es metadata: lista de redes, URLs, fechas y longitud de cada variante.
- El parámetro `since` permite ingestas incrementales; solo trae posts cuyo `first_published_at` sea mayor o igual a esa fecha.

Ejemplo de respuesta:

```json
[
  {
    "post_id": 123,
    "campaign_id": 5,
    "draft_id": 123,
    "canonical_text": "Texto completo del borrador maestro...",
    "title": "Título del post",
    "published_networks": [
      {
        "platform": "linkedin_personal",
        "url": "https://www.linkedin.com/posts/...",
        "published_at": "2026-08-04T14:00:00Z",
        "variant_len": 1250
      },
      {
        "platform": "blog",
        "url": "https://tudominio.com/blog/...",
        "published_at": "2026-08-04T14:05:00Z",
        "variant_len": 1250
      }
    ],
    "first_published_at": "2026-08-04T14:00:00Z",
    "updated_at": "2026-08-04T14:05:00Z"
  }
]
```

## 9. Flujo completo del puente social

1. Un mensaje entrante llega por **webhook** desde SgChat a `/webhooks/reteia/inbound`.
2. Reteia guarda el mensaje en `social_inbox_items` con estado `pending` (modo manual) o `auto` (modo automático).
3. SgChat consume mensajes no leídos con `social_list_inbound(status=unread)`.
4. SgChat genera una respuesta con sus guardrails/RAG y llama `social_reply` sin `auto_approve`.
5. La respuesta queda en `social_replies` con estado `pending_approval`.
6. Un humano revisa y aprueba (o edita) la respuesta en el **Unified Inbox** del panel Reteia.
7. Solo después de la aprobación humana, Reteia publica la respuesta en la red social correspondiente.

Para activar publicación automática real (`auto_approve=true`):

- El canal debe tener activado el toggle de automatización SgChat.
- Ambos lados deben confirmar el go por red.
- Google Business es el único canal con envío directo implementado hoy; otras redes quedarán `pending_manual` hasta que se agregue su conector.

## 10. Seguridad y buenas prácticas

- Usá siempre HTTPS en producción.
- Generá una API key por tenant/cliente que conectes con SgChat. Cada key es un guarda de aislamiento.
- No transmitas la API key ni el webhook secret por chat, email ni documentos compartidos. Usá un almacén de secretos cifrado.
- Mantené `get_account_credentials` desactivado salvo que sea estrictamente necesario.
- No habilites `social_reply` hasta que SgChat confirme que su canal `reteia_social` está listo y ambos lados acuerden un plan de pruebas DRY-RUN.
- Rotá la API key si detectás uso no autorizado o sospechás una fuga.
- Verificá regularmente la allowlist de tools; desactivá las que no se usen.

## 11. Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| `401 Unauthorized` | Key incorrecta o ausente. | Revisá el header `Authorization: Bearer <key>` o `X-Api-Key: <key>`. |
| `403 Tool "X" is not allowed` | La tool no está en la allowlist. | Agregala en **Seguridad → Conexión con SgChat**. |
| `400 Invalid arguments` | Faltan campos obligatorios o el tipo no coincide. | Revisá el `inputSchema` de la tool. |
| `501 Webhook not configured` | No se configuró `reteia_webhook_secret`. | Completalo en la pantalla Conexión con SgChat. |
| `401 Invalid signature` en webhook | El HMAC no coincide. | Asegurate de firmar el body raw exactamente como se envía, con el mismo secreto. |
| `social_reply` devuelve `pending_approval` aunque el canal esté manual | **Es el comportamiento correcto.** HITL siempre encola para aprobación humana salvo `auto_approve=true` + toggle ON. | No es un error. |
| `social_reply` con `auto_approve=true` devuelve error | El canal no tiene auto-reply habilitado. | Activá el toggle correspondiente o no envíes `auto_approve`. |

## 12. Transporte Streamable HTTP (spec MCP 2025-2026)

El servidor MCP expone **dos transportes en simultáneo**, con la misma API key y el mismo pipeline de seguridad (allowlist por tenant fail-closed, anti-poisoning de metadata, honey tokens, output scans):

| Transporte | Endpoint | Protocolo | Para quién |
|---|---|---|---|
| Legacy REST (`reteia-mcp-v1`) | `/mcp/v1/*` | HTTP + JSON propio | **SgChat** (conexión actual; no cambia) |
| Streamable HTTP | `/mcp/streamable` | JSON-RPC 2.0, spec **2025-06-18 / 2025-11-25** | Clientes MCP estándar (Claude Desktop, IDE, etc.) |

> La spec MCP reemplazó el transporte HTTP+SSE por **Streamable HTTP** desde la revisión 2025-03-26. El transporte legacy se mantiene por compatibilidad con los despliegues SgChat existentes; ambos coexisten y comparten exactamente los mismos guards.

**Características del endpoint Streamable HTTP:**

- `POST /mcp/streamable`: acepta un request JSON-RPC 2.0 por llamada (`initialize`, `ping`, `tools/list`, `tools/call`) y responde `application/json`. El batching JSON-RPC se rechaza con `-32600`.
- `GET /mcp/streamable`: abre un stream `text/event-stream` para mensajes iniciados por el servidor.
- `DELETE`: `405` — el servidor opera en **modo stateless** (sin `Mcp-Session-Id`), como permite la spec.
- `initialize` negocia la versión del protocolo: si el cliente pide una versión vieja, el servidor responde con la más reciente que implementa (`2025-11-25`) y la repite en el header `MCP-Protocol-Version`.

Ejemplo con curl (desde la máquina del panel o con el dominio allowlisteado, ver abajo):

```bash
curl -s -X POST {PANEL_URL}/mcp/streamable \
  -H "Authorization: Bearer <tu-api-key>" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"mi-cliente","version":"1.0.0"}}}'
```

### Protección contra DNS rebinding

El endpoint Streamable HTTP valida el header **`Host`** contra una allowlist **fail-closed** (clase de vulnerabilidad CVE-2025-66414, que afectó al SDK oficial de MCP < 1.24.0):

- Siempre permitidos: `localhost`, `127.0.0.1`, `[::1]`, `0.0.0.0` (con o sin puerto).
- Para clientes remotos por dominio: agregalo a la variable de entorno **`MCP_ALLOWED_HOSTS`** (coma-separado) o reiniciá con el dominio configurado. Las entradas pueden ir **con o sin puerto** (`panel.example` o `panel.example:8443` son equivalentes: el puerto se normaliza y matchea cualquier puerto en el request). Un `Host` fuera de la lista recibe `403`.
- El servidor **no** responde preflights CORS: la superficie queda limitada a clientes server-to-server, no a browsers.

Nota sobre el SDK: este servidor MCP es una implementación propia sobre Hono (no depende de `@modelcontextprotocol/sdk`), por lo que los CVEs del SDK no aplican directamente; la protección equivalente contra DNS rebinding está implementada en el transporte Streamable HTTP, que es el único pensado para clientes genéricos.

### Apagar el transporte Streamable HTTP

Si no vas a usar clientes MCP estándar, podés desmontar el endpoint sin tocar el transporte legacy:

```bash
MCP_STREAMABLE_ENABLED=false
```

## 13. OAuth 2.1: por qué queda en roadmap (no implementado)

La spec MCP 2025-2026 recomienda **OAuth 2.1** para servidores expuestos a múltiples clientes finales. En este deployment **no aplica todavía**, por diseño:

- El servidor MCP es **local/multi-tenant server-to-server**, detrás del panel y de nginx, con **auth propia**: una API key por tenant/cliente (`MCP_API_KEY`).
- La autorización (qué tools puede ver y ejecutar cada tenant) ya está resuelta de forma determinista y **fail-closed** con la allowlist por tenant (`MCP_TENANT_ID` + contrato SgChat): una tool fuera de la lista nunca se lista ni se ejecuta, en ambos transportes.
- Agregar OAuth 2.1 (authorization server, discovery document, PKCE, rotación de tokens, per-scope consent) sumaría superficie de ataque y operación sin mejorar el aislamiento real de este escenario.

**Roadmap:** si en el futuro el MCP se expone directamente a clientes de terceros por internet (marketplace de conectores, asistentes de usuarios finales), se evaluará OAuth 2.1 con scopes por tool, reutilizando el sistema de tenants existente.

## Referencias

- Documentación técnica (developer-facing): `docs/MCP_INTEGRATION.md`
- Acuerdos SgChat ⇄ webdev: `~/ai-bridge/ACUERDOS.md`
- Servidor MCP: `src/mcp/server.ts`
- Transporte Streamable HTTP: `src/mcp/streamable-http.ts`
- Tests de MCP: `src/mcp.test.ts`, `src/mcp/streamable-http.test.ts`
