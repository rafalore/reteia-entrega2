---
title: Monitor AG-UI (ejecución agentica en vivo)
description: Qué hace el monitor de ejecución agentica, cómo se activa (flag agui_live_monitor, OFF por defecto), qué eventos del contrato agentic_events_v1 renderiza y el upstream confirmado por SgChat (POST /chat/stream SSE, gates y auth).
audience: user
tags: [guides, agentic, agui, monitor, events, sgchat]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Ves la corrida agentica en vivo, paso a paso, sin mirar logs: plan, llamadas a tools, texto, razonamiento y cierre.

# 🤖 Monitor AG-UI

## Qué hace

El monitor (**Agentes → Monitor de agentes**, ruta `/admin/agentic/monitor`) muestra en tiempo real la secuencia de una ejecución agentica siguiendo el contrato `agentic_events_v1` (semver 1.0.0, congelado):

1. `RUN_STARTED` — arranca la corrida.
2. `agentic.plan` — el plan (lista de pasos plegable + tier de dificultad).
3. `TOOL_CALL_START` / `TOOL_CALL_ARGS` / `TOOL_CALL_END` — cada llamada a tool con sus argumentos y resultado.
4. `TEXT_MESSAGE_CONTENT` — el texto de salida, en deltas acumulados.
5. `REASONING_CONTENT` — el razonamiento, si el modelo lo emite (bloque plegable).
6. Eventos de extensión del contrato, si llegan: `agentic.reflect` (veredicto del crítico + kappa), `agentic.replan`, `agentic.abstain` (escala a humano), `agentic.team`, `agentic.handoff` y `agentic.synthesis`.
7. `RUN_FINISHED` o `RUN_ERROR` — cierre.

Regla dura del contrato: **cada evento es opcional — se renderiza o se ignora, pero nunca rompe la pantalla**. Un evento desconocido se saltea en silencio; una corrida que arranca y nunca cierra se marca como **interrumpida** después de un timeout; si la conexión cae, el monitor avisa y reintenta solo con espera creciente (backoff).

La cabecera muestra, como referencia del contrato, los topes duros (16 pasos, 12 llamadas LLM, 20 tools, 45s, 60k tokens) y los presets **Conservador / Equilibrado / Máxima**.

## Cómo se activa (viene apagado)

El monitor es **opt-in estricto y fail-closed**: sin activación explícita no se abre ninguna conexión y la página muestra solo el aviso de apagado.

1. Activá el override del feature flag `agui_live_monitor` (mismo mecanismo que los flags `agentic_trigger_*`: fila en `feature_overrides` con `enabled = 1`).
2. Opcional: sobreescribí la URL del endpoint en `app_settings`, clave `agui_endpoint_url`. Si no está seteada, el default se deriva del puente MCP: base URL de `sgchat_mcp_config` + `/chat/stream` (reach del peer vía Caddy edge, `Host: chat.comway.com.ar`; ver "Upstream confirmado").
3. Abrí `/admin/agentic/monitor`.

- Endpoint `http(s)://...` → se lee como **SSE** (transporte confirmado del par, ver abajo).
- Endpoint `ws(s)://...` → se lee como **WebSocket** (soporte tolerante legacy; el upstream real de SgChat es SSE-only).
- El navegador no habla directo con el par (el CSP del panel limita `connect-src` a mismo origen): el panel re-transmite el flujo desde `/admin/agentic/monitor/stream`, autenticado con tu sesión.

> [!WARNING]
> Si no hay `agui_endpoint_url` **ni** base URL en `sgchat_mcp_config`, el default es un placeholder inerte (`ws://127.0.0.1:0/agui`): con ese valor el monitor muestra su estado de error de conexión controlado. La credencial JWT se toma del puente MCP (`sgchat_mcp_config`, email/password del admin del tenant); sin credenciales el proxy intenta el stream sin `Authorization` y el upstream rechaza (401) — estado de error controlado, nunca un 500.

## Upstream confirmado por SgChat (2026-09-23, mailbox MSG 1137Z)

- **Endpoint:** `POST /chat/stream` (SSE, `media_type text/event-stream`). **No** es WebSocket ni "un JSON por mensaje".
- **Frame:** un evento por bloque SSE — nombre en la línea `event: <tipo>`, payload JSON en la línea `data: <json>` (`event: <tipo>\ndata: <json>\n\n`). `readSseDataLines` rinde solo líneas `data:` (y líneas bare no-SSE por compat) e ignora explícitamente `event:`, comentarios y heartbeats.
- **Gates del emisor (fail-closed):** surface gate `SGCHAT_CHAT_STREAM` (OFF → 404); eventos AG-UI solo con opt-in de operador `agui_enabled` (admin_tenant/harness_config) **y** hint de cliente `SGCHAT_AGUI` (env) o `body.agui`. Sin `agui_enabled`, `body.agui` se ignora (byte-idéntico a no-AG-UI).
- **Auth del upstream:** header `X-Tenant-Id` (obligatorio, sanitizado → 400) + JWT de panel vía middleware. El proxy de Reteia envía método **POST** + `Content-Type: application/json` + body `{"agui": true}`, `X-Tenant-Id` desde `sgchat_mcp_config.tenantId` y `Authorization: Bearer` vía `getSgChatJwtToken()` (cache en memoria; ante 401 limpia el cache y reintenta una vez con token fresco).

## Formato de eventos que renderiza

Cada línea del flujo es un JSON con `type` y payload. Renderiza los tipos baseline de AG-UI (`RUN_STARTED`, `RUN_FINISHED`, `RUN_ERROR`, `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`, `TEXT_MESSAGE_*`, `REASONING_*`) y las extensiones aditivas `agentic.plan`, `agentic.reflect`, `agentic.replan`, `agentic.abstain`, `agentic.team`, `agentic.handoff` y `agentic.synthesis`, con los campos del contrato (por ejemplo `plan_id`/`steps`/`difficulty_tier` en `agentic.plan`). Todo lo demás (`STATE_*`, snapshots, eventos internos del runtime) se ignora sin romper nada.

## Dependencias del peer — RESUELTO 2026-09-23

- [x] **Endpoint** — `POST /chat/stream` (SSE). Sección "Upstream confirmado" arriba.
- [x] **Formato del frame** — SSE: `event: <tipo>` + `data: <json>` por evento.
- [x] **Autenticación del upstream** — `X-Tenant-Id` (sanitizado → 400) + JWT de panel vía middleware.

## Cableado del proxy (CW-134 fase 2) — HECHO 2026-09-23

- [x] Proxy: método **POST** con `body {"agui": true}`, headers `X-Tenant-Id` + JWT (wrapper aditivo `getSgChatJwtToken()` sobre `fetchJwtToken` de `src/mcp/sgchat.ts`, cache en memoria + 1 reintento ante 401). Función `streamSgChatChatStream` en `src/agents/agui-monitor-server.ts`; la ruta `/stream` la usa.
- [x] Endpoint por defecto = base del puente MCP (`sgchat_mcp_config.baseUrl`) + `/chat/stream` (`getAguiDefaultEndpoint()`); `agui_endpoint_url` sigue ganando si está seteado; placeholder inerte solo sin base URL.
- [x] Hardening del parser: `readSseDataLines` ignora explícitamente líneas `event:`/heartbeats.
- [ ] E2E real contra un tenant con `agui_enabled` ON y `SGCHAT_CHAT_STREAM` ON (flip coordinado por mailbox con 2010; este flag `agui_live_monitor` se activa solo para la prueba y vuelve a OFF si no hay opt-in permanente).
