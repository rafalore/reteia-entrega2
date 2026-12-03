---
title: CRM genérico vía MCP
description: Conectá cualquier CRM que publique un servidor MCP por HTTP. El panel descubre las tools, propone un mapeo sobre entidades canónicas (Lead, Contacto, Oportunidad, Cliente, Soporte) y sincroniza leads calificados con idempotencia y reintentos. La propuesta nunca se aplica sola — siempre hay confirmación humana.
audience: user
tags: [guides, crm, mcp, integrations, sync, mapping]
last_verified: 2026-11-12
status: draft
---
# 🔌 CRM genérico vía MCP

La integración CRM genérica te conecta con **cualquier CRM que hable el protocolo MCP** (Model Context Protocol) por HTTP, sin código a medida por cada proveedor. El panel descubre las acciones ("tools") que el CRM publica, **propone** cómo mapearlas sobre cinco entidades canónicas — Lead, Contacto, Oportunidad, Cliente y Soporte (ticket) — y sincroniza **leads calificados** hacia el CRM remoto.

Regla de oro: **el panel propone, vos decidís**. Nada se sincroniza hasta que un humano confirme el mapeo, y toda la función queda detrás de un interruptor (feature flag) que viene **apagado**.

## Activar la función

1. Andá a **Integraciones → CRM (MCP)** (`/admin/integrations/crm`).
2. Si la función está apagada, vas a ver una pantalla para activarla. El cambio aplica a tu espacio de trabajo (tenant).
3. Si no tenés acceso, pedile a quien administra el panel que la active.

## Primer uso: el asistente (4 pasos)

El asistente (`/admin/integrations/crm/wizard?step=1`) te lleva de cero a sync activada:

1. **Conectar tu CRM**: nombre, URL base del servidor MCP, tipo de autenticación (ninguna, Bearer o API key por header) y token. El token se guarda **cifrado** y nunca se muestra en pantalla. Al guardar, el panel ejecuta `initialize` y `tools/list` para verificar que el servidor responde.
2. **Revisar el mapeo propuesto**: el panel cruza los nombres de tools y campos con los canónicos y te muestra una propuesta con nivel de confianza (alta / media / baja / sin candidato). Podés aceptar todo lo de confianza alta con un clic, o ajustar campo por campo. Guardar confirma el mapeo.
3. **Probar de punta a punta**: una lectura de muestra (`limit 1`) con la tool de lectura elegida, usando tu conexión y tu mapeo reales.
4. **Activar la sincronización**: elegís push (recomendado) y, si querés, pull (viene apagado por defecto).

## Conectores: crear y probar

En **CRM (MCP)** podés administrar varios conectores:

- **Transporte**: hoy solo se ejecuta **HTTP** (JSON-RPC). `stdio` y `SSE` se pueden anotar pero el panel todavía no los ejecuta: te va a avisar si los elegís.
- **Probar conexión**: ejecuta `initialize` + `tools/list` y guarda el estado (`conectado` / `error`), la versión del protocolo y un resumen (nº de tools, prompts y recursos). Si falla, el error queda visible en el listado.

## El mapeo (`/admin/crm-mapping/:id`)

Para cada entidad canónica elegís:

- **Tool de lectura** y **tool de escritura** (dropdown con todas las tools publicadas).
- **Campo por campo**: cada campo canónico tiene un dropdown con los campos remotos de la tool de escritura y la opción **"— ignorar —"**. Junto a cada uno ves la confianza de la propuesta y su puntaje.

Acciones disponibles:

- **Regenerar propuesta**: vuelve a leer `tools/list` en vivo y arma una propuesta nueva (estado: *propuesta*).
- **Aceptar todo lo de confianza alta**: confirma solo las propuestas seguras; el resto queda ignorado.
- **Guardar y confirmar**: tu edición queda confirmada y recién ahí se puede sincronizar.

## Sincronización

### Push de leads calificados

- Los leads se encolan con una **clave de idempotencia** estable (hash de tenant + conector + id de lead): el mismo lead nunca se envía dos veces, aunque lo encolen sistemas distintos.
- La **cola** (`crm_sync_queue`) muestra estado, intentos y último error de cada ítem. Podés verla en la misma pantalla de mapeo.
- Ante un error, el ítem se **reintenta con backoff** (30 s, 60 s, 120 s…); tras **5 intentos** pasa a estado *error* y queda ahí para revisión — no se reejecuta solo.
- **Sincronizar ahora** procesa los pendientes del tenant al momento. Además, el servidor **drena la cola automáticamente cada 60 s** (hasta 20 ítems por corrida) mientras la función `crm_generic_mcp` esté activa para el tenant — no hace falta disparar nada a mano.
- **Errores a nivel tool**: si el CRM remoto rechaza la escritura dentro de un HTTP 200 (envelope MCP con `isError:true`, p. ej. un error de ACL de Odoo), el cliente MCP lo trata como **fallo real**: el ítem reintenta con backoff y queda con su último error visible en la cola. Un `done` siempre significa que el CRM aceptó la entrega.
- **ID externo en el destino**: el campo canónico `id_externo` aparece en el mapeo y el asistente lo propone solo cuando el CRM expone un campo equivalente (p. ej. `x_ext_lead_ref` en Odoo). Al confirmar el mapeo, el `external_id` del lead se envía **solo** a ese campo remoto — no se duplica como campo suelto en el payload.

### Endpoint JSON para sistemas externos

`POST /admin/api/crm/leads` con sesión autenticada y permiso `crm.manage`:

```json
{ "connector_id": 1, "lead": { "id": "lead-123", "nombre": "Ana", "email": "ana@ejemplo.com", "score": 90 } }
```

Devuelve `{ ok, queued, idempotency_key }`. Rechaza el pedido si el push no está activo o el mapeo no está confirmado.

### Pull (opcional, apagado por defecto)

Lee estados remotos (oportunidades o leads, según el mapeo) y guarda un snapshot en la cola. No escribe nada en el CRM remoto.

## Ingest de leads M2M (contrato canonical v1)

Endpoint **público** (sin sesión) para que **SgChat u otro sistema** empuje leads directo a la cola de sync: `POST /api/v1/crm/leads/ingest`. La autenticación es por header, con una API key **por tenant**, generada en **Vinculación de clientes → Ingest M2M** y guardada cifrada (se muestra **una sola vez** al generarla).

> **Estado del contrato**: la forma del Lead y el `external_id` ya están acordadas con Odoo por mailbox. **SgChat todavía no countersignó este contrato** (pendiente): hasta entonces, tratá el payload como v1 candidata.

### Auth

```
X-Reteia-Api-Key: rl_<64 hex>
```

- Sin header o key inválida/revocada → `401`.
- Feature flag `crm_generic_mcp` apagado para el tenant → `403`.

### Payload

```json
{
  "title": "Consulta por fibra 600Mb",
  "contact_name": "Ana Pérez",
  "email": "ana@ejemplo.com",
  "phone": "+54 9 11 5555 5555",
  "mobile": "+54 9 11 5555 5555",
  "source": "sgchat",
  "score": 80,
  "notes": "Preguntó por disponibilidad en CABA",
  "kind": "lead",
  "external_id": "sgchat:<uuid>",
  "connector_id": 1,
  "ispcube_id": 10234,
  "sgchat_conversation_id": "conv-123"
}
```

| Campo | Tipo | Req. | Notas |
| --- | --- | --- | --- |
| `title` | string | **sí** | Título del lead. |
| `contact_name` | string | no | Nombre del contacto. |
| `email` | string | no | Se valida formato. |
| `phone` / `mobile` | string | no | Teléfonos. |
| `source` | string | no | Origen (p. ej. `sgchat`). |
| `score` | number | no | Entero 0..100. |
| `notes` | string | no | Notas libres. |
| `kind` | enum | no | `lead` (default) u `opportunity`. |
| `external_id` | string | no | **Clave de dedup**: `"<source>:<uuid>"`. |
| `connector_id` | number | no | Si falta, el conector activo con mapeo confirmado del tenant. |
| `ispcube_id` | number | no | Si viene (con o sin `sgchat_conversation_id`), upsert en el linkage triple. |
| `sgchat_conversation_id` | string | no | Clave del upsert de vinculación (única por tenant). |

### Idempotencia

La cola tiene `UNIQUE(tenant_id, idempotency_key)` y la key se deriva del `external_id`. Repetir el mismo `external_id` **no duplica**: la primera llamada responde `202 { ok, queued: true, idempotency_key }` y las siguientes `200 { ok, queued: false, duplicate: true, idempotency_key }` sin encolar de nuevo. Sin `external_id` cada llamada encola un lead nuevo (se genera un id interno).

### Errores

| Código | Cuándo |
| --- | --- |
| `400` | Body no es JSON válido. |
| `401` | Falta el header o la key es inválida/revocada. |
| `403` | Feature flag apagado para el tenant. |
| `404` | `connector_id` inexistente en el tenant, o ningún conector confirmado como default. |
| `409` | El mapeo del conector no está confirmado. |
| `422` | Payload inválido (detalle en español en `error`): falta `title`, `score` fuera de 0..100, `kind` inválido, email inválido, `ispcube_id` no entero, etc. |

### Ejemplo curl

```bash
curl -X POST https://<tu-panel>/api/v1/crm/leads/ingest \
  -H "X-Reteia-Api-Key: rl_<tu-api-key>" \
  -H "Content-Type: application/json" \
  -d '{"title": "Consulta por fibra 600Mb", "contact_name": "Ana Pérez", "source": "sgchat", "score": 80, "external_id": "sgchat:<uuid>", "sgchat_conversation_id": "conv-123"}'
```

El lead encolado se procesa como cualquier otro push: traducción con el mapeo confirmado, reintentos con backoff y 5 intentos máximos. El status de vuelta (stage/probability/won) sigue el flujo de pull.

## Captura web de leads (formularios públicos)

Tu landing (u otro formulario web) puede mandar leads **directo a la cola de sync** con el endpoint público y anónimo `POST /api/v1/leads/capture`: sin sesión y sin API key, pensado para un formulario abierto. Anti-bots por **honeypot**: el campo `website` (o `url`) tiene que venir vacío y oculto; si viene con contenido, el envío se rechaza con un error genérico de validación (422) sin revelar por qué.

**CORS**: el endpoint responde el preflight `OPTIONS` y refleja `Access-Control-Allow-Origin` en cada respuesta, para que un `fetch` cross-origin desde la landing (p. ej. `comway.com.ar` → `reteia.comway.com.ar:27443`) funcione en el browser. Por default acepta cualquier origen (`*`, reflejado): la protección real es el honeypot, y el producto es white-label — cualquier dominio de tenant tiene que poder postear sin tocar config. Para restringir, definí `LEAD_CAPTURE_CORS_ORIGINS` en el `.env` como lista comma-separated de orígenes exactos; los que no estén en la lista quedan bloqueados por el browser (el endpoint responde `403` al preflight).

### Requisitos

- **CRM (MCP) activo** para el tenant (`crm_generic_mcp` ON) **y** la captura web activada (`lead_web_capture` ON). Ambos flags, si falta alguno el endpoint responde `403`. Vienen **apagados por default** (fail-closed).
- Un **conector activo con mapeo confirmado** (el mismo que usa el sync); si no hay, responde `404`.
- La captura opera siempre sobre el **tenant owner (`default`)**: la landing pública es del dueño del panel.
- Interruptor y tutorial embebidos en **Vinculación de clientes** (`/admin/integrations/crm/linkage`).

### Payload

```json
{
  "name": "Ana Pérez",
  "email": "ana@ejemplo.com",
  "phone": "+54 9 11 5555 5555",
  "company": "Comway SRL",
  "message": "Quiero fibra 600Mb en CABA",
  "website": "",
  "connector_id": 1
}
```

| Campo | Tipo | Req. | Notas |
| --- | --- | --- | --- |
| `name` | string | **sí** | Nombre de quien escribe. |
| `email` | string | no | Se valida formato. |
| `phone` | string | no | Teléfono. |
| `company` | string | no | Va a las notas como `Empresa: <valor>`. |
| `message` | string | no | Va a las notas. |
| `website` / `url` | string | no | **Honeypot**: dejalo vacío. Si tiene contenido, el envío se rechaza (bot). |
| `connector_id` | number | no | Si falta, el conector activo con mapeo confirmado del tenant owner. |
| `area` | string | no | Área canónica del lead (`ventas`, `soporte`, `administracion`, `marketing`). Enruta el email de aviso a los responsables del área. |

Cada lead entra como CanonicalLead de **fuente `web`** y **kind `lead`** (nombre y título = `name`). Por default el endpoint **no envía emails** ni toca otras integraciones: solo encola. Si activás el módulo **Aviso de leads entrantes** (`lead_notify`, en Módulos), además avisa cuando se captura un lead: primero por el chat integrado de tu sitio (SgChat) si está conectado; si no, por email a los responsables activos del área (ABM en `/admin/responsibles`) o, si no hay, a la dirección de notificaciones. Con SgChat integrado el aviso va solo por el chat (sin duplicar por email). El aviso es opcional y nunca rompe la captura.

### Idempotencia (CW-81)

La clave de dedup se **genera del lado del servidor** (`reteia:<uuid>`, formato del contrato CW-81) y se envía al CRM remoto por el campo mapeado `id_externo` (p. ej. `x_ext_lead_ref` en Odoo). El formulario no puede controlarla: cada envío válido encola un lead nuevo, y la cola evita duplicar por `UNIQUE(tenant_id, idempotency_key)`.

### Errores

| Código | Cuándo |
| --- | --- |
| `400` | Body no es JSON válido. |
| `403` | Captura web apagada (falta `lead_web_capture` o `crm_generic_mcp`). |
| `404` | `connector_id` inexistente, o ningún conector confirmado como default. |
| `409` | El mapeo del conector no está confirmado. |
| `422` | Payload inválido (detalle en español en `error`): falta `name`, email inválido, honeypot lleno, etc. |

## Vinculación de clientes (`/admin/integrations/crm/linkage`)

Cada cliente se identifica entre sistemas por un **linkage triple**:

| Campo | Quién lo crea | Dónde |
| --- | --- | --- |
| `reteia_tenant_id` | Reteia | Tu espacio de trabajo (tenant) |
| `sgchat_conversation_id` | Reteia | La conversación del cliente en SgChat |
| `ispcube_id` | **Odoo/ISPCube** | El ID del cliente en ISPCube (entero positivo) |

**Ownership**: la clave cross-sistema de cliente es `ispcube_id`, owned por Odoo/ISPCube. Reteia owns los otros dos campos y los persiste por tenant en la tabla `crm_client_linkage`. **Odoo es espejo de solo lectura de ISPCube: el panel nunca escribe ni crea identidad de clientes en Odoo.** En esta pantalla solo *referenciamos* IDs que ya existen allá — el `ispcube_id` no se inventa: se toma de Odoo/ISPCube, que son la fuente de verdad.

Qué podés hacer acá:

- **Agregar/editar/eliminar** vinculaciones. Al menos uno de los dos IDs (`sgchat_conversation_id` o `ispcube_id`) tiene que estar cargado; `ispcube_id` tiene que ser un entero positivo.
- La conversación de SgChat es **única por tenant** (índice único parcial): dos clientes del mismo espacio de trabajo no pueden compartirla.
- El listado solo muestra las vinculaciones de tu tenant (aislamiento fail-closed; el dueño del panel ve todas).

La etiqueta (`display_label`) es solo un nombre legible para tu equipo; no viaja a ningún sistema externo.

## Solución de problemas

- **"La conexión falló"**: revisá la URL base (sin barra final no hace falta), el tipo de autenticación y el token. Si el servidor usa una ruta distinta para llamar tools, configurá *Ruta de llamada a tools* (por defecto `tools/call`).
- **Propuesta vacía o casi vacía**: el `inputSchema` de las tools no declara campos reconocibles. Probá *Regenerar propuesta* y completá el mapeo a mano: los dropdowns listan todo lo que el servidor publica.
- **Errores 429 / rate limit**: el cliente MCP respeta `Retry-After`; los ítems de la cola reintentan solos con backoff. Si persiste, aumentá el intervalo entre corridas.
- **Sync no ejecuta nada**: verificá tres cosas — la función activada para tu tenant, el conector activo, y el mapeo en estado *confirmado*. Sin las tres, la cola se omite a propósito (fail-closed).
- **"Transporte no soportado"**: elegiste `stdio` o `SSE`; por ahora el panel solo ejecuta HTTP.

## Privacidad y seguridad

- El token de autenticación se guarda cifrado (AES-256-GCM) con la clave del panel (`PANEL_ENCRYPTION_KEY`).
- Cada tenant ve solo sus conectores y su cola (aislamiento fail-closed; el dueño del panel ve todo).
- Los leads se transmiten solo al servidor MCP que configuraste; no pasan por terceros.

## Ejemplos de CRM compatibles

Cualquier servidor MCP sobre HTTP: CRMs con adaptador MCP propio, instancias autoalojadas con puente MCP (por ejemplo, un puente MCP sobre Odoo, HubSpot o Salesforce), o servicios internos tuyos que expongan tools de lectura/escritura de contactos. Si publica `initialize` y `tools/list`, el panel puede proponer un mapeo.
