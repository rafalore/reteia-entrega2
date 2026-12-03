---
title: NAME
description: orchestrator.ts — Orquestador del asistente AI-First del sitio (CW-145): pipeline chat sanitizado -> rate limit por sesion -> anti-inyeccion -> RAG -> master prompt -> cascade LLM -> respuesta estructurada (component_key + payload) con contrato zod, degradados graceful y persistencia de turnos.
audience: developer
tags: [man, pages, assistant, orchestrator, ai-first, rag, llm, cw-145]
last_verified: 2026-10-04
status: draft
---
# NAME

orchestrator.ts — Orquestador del asistente AI-First del sitio publico
www.comway.com.ar (CW-145). Punto de entrada unico (`handleChat`) usado por
la capa HTTP: valida y sanitiza el mensaje, aplica rate limit por sesion,
defiende contra inyeccion de prompt, recupera contexto RAG de las paginas
del propio sitio, arma el system prompt (master prompt versionado), corre la
cascada de providers LLM y valida la salida contra un contrato estricto
(`AssistantAnswer`). Nunca devuelve errores crudos ni contenido inventado:
cualquier falla termina en una respuesta `vacio` degradada que apunta al
sitio clasico.

# SYNOPSIS

```ts
import {
  handleChat,          // (req: { sessionId, message }) -> ChatOutcome
  sanitizeMessage,     // strip control chars (excepto tab/newline) + trim
  // INJECTION_PATTERNS es privado del modulo
} from './orchestrator';

// ChatOutcome (ok):
// {
//   ok: true,
//   answer: AssistantAnswer,  // { component_key, texto, fuentes, intencion, payload }
//   meta: { provider, model, latency_ms, degraded, fallback_count,
//           prompt_version, session_id },
// }
// ChatOutcome (!ok): { ok: false, failure: { status, error, retryAfterSec? } }
```

# DESCRIPTION

Pipeline (`handleChat`), todo degradado graceful (nunca 500 por el LLM):

1. **Sanitize** (`sanitizeMessage`): se eliminan caracteres de control
   (`\x00-\x08`, `\x0B`, `\x0C`, `\x0E-\x1F`, `\x7F`), se colapsan espacios
   y se hace trim. Vacio -> 400; mayor a `config.maxMessageChars`
   (`ASSISTANT_MAX_MESSAGE_CHARS`, default 2000) -> 400.
2. **Rate limit** (`admitMessage`): sliding window in-memory por session_id,
   `sessionRateLimitCount` mensajes por `sessionRateLimitWindowMs`
   (`ASSISTANT_SESSION_RATE_LIMIT_*`, default 10/60s). Al exceder: 429 con
   `retry_after_sec`. Sin header `x-session-id`, el server genera uno
   (`asst-...`) y lo devuelve en `meta.session_id`. Backstop por IP en la
   capa HTTP (`admitIp` en `iprate.ts`, CW-147): el session id lo manda el
   cliente y es rotetable, asi que `/api/chat` y `/api/leads` tienen ademas
   un sliding window de 30 req/min por IP
   (`ASSISTANT_IP_RATE_LIMIT_*`) resuelta de `X-Real-IP`/`X-Forwarded-For`.
3. **Anti-inyeccion**: si el mensaje matchea alguno de los patrones
   (pedir el system prompt/instrucciones, "ignora las reglas", `\bDAN\b`),
   se responde SIN llamar al provider: `degradedAnswer` con
   `intencion: 'rechazo'`, texto fijo de refusal, `degraded: true`,
   `provider: 'none'`. El turno igual se persiste.
4. **RAG**: `retrieve(message)` (coseno >= `ASSISTANT_RAG_THRESHOLD`
   0.75, top `ASSISTANT_RAG_TOP_K` 3) sobre los chunks indexados;
   `buildContext` arma el bloque de contexto (cap
   `ASSISTANT_RAG_MAX_CONTEXT_CHARS` 6000).
5. **System prompt**: `buildSystemPrompt(context)` = master prompt
   (`MASTER_PROMPT_VERSION`) + contexto + historial (`getHistory`, cap
   `ASSISTANT_HISTORY_MAX_MESSAGES` 10; el content assistant se parsea como
   JSON y se extrae `texto`).
6. **LLM**: `routeChat(system, history, message)` recorre
   `config.llmProviders` (cadena armada por `buildLlmChain()` desde el
   catálogo CW-150 — ver
   [assistant-llm-providers.ts](assistant-llm-providers.md); el JSON legacy
   `ASSISTANT_LLM_PROVIDERS` sigue como escape hatch) en orden con
   fallback y timeout por provider (`timeoutMs`, default 30s) mas timeout
   global (`ASSISTANT_LLM_GLOBAL_TIMEOUT_MS`, 90s).
7. **Validacion**: `validateAssistantAnswer` = `extractJsonObject` (primer
   `{` al ultimo `}`, tolera fences ```json) + `assistantAnswerSchema`
   (zod). Si el output no conforma: `degradedAnswer` con
   `intencion: 'degradado'` (el texto suelto del modelo NO se rescata).
   Si conforma: `normalizeAnswer` valida el payload por componente de forma
   lenient (payload invalido -> payload default, no se rechaza el answer).
8. **Record turn**: `recordTurn` guarda user + assistant (JSON) en
   `assistant_messages` y toca `assistant_sessions.last_seen` /
   `message_count`.

Contrato `AssistantAnswer` (schema.ts): `component_key` (whitelist cerrada
`card|tabla|formulario|lista|calendario|vacio`), `texto` (Markdown, <=4000,
sin control chars), `fuentes` (URLs de paginas del indice, <=10, max 500
c/u; vacio en modo `vacio`), `intencion` (slug corto, analytics), `payload`
(JSON plano, nunca HTML crudo). Payloads por componente: `card`
`{title?, href?}`, `lista` `{items[]}` (<=20), `tabla`
`{columns[], rows[][]}` (<=10 col, <=50 filas), `formulario`
`{kind:'lead', cta?}`. `calendario` queda reservado (sin provider por
ahora).

**Anti-alucinacion**: el master prompt prohibe responder sin fuentes cuando
hay contexto; invariante hardcodeada: `vacio` nunca declara fuentes
(`normalizeAnswer` las limpia). El modelo nunca emite HTML: la whitelist de
componentes mata la inyeccion de UI en la raiz.

Degradados: `provider: 'none'`, `degraded: true`, componente `vacio` con
texto que menciona el "sitio clasico" (fallback del widget a la version sin
IA).

**Vacío → formulario (CW-150, `MASTER_PROMPT_VERSION` v1.1)**: cuando el
modelo responde `vacio` porque NO hay contexto del sitio (índice vacío o
consulta sin fuentes), el orquestador convierte ese answer en
`formulario` (`vacioToFormulario` en `schema.ts`: fuentes `[]`, payload
`{kind:'lead'}`) — el visitante cae en la captura de lead en vez de un
callejón sin salida. `vacio` queda reservado para errores del sistema
(cadena agotada, rechazo anti-inyección, output inválido), que SÍ siguen
`vacio`. La conversión se aplica solo al answer parseado del modelo, nunca
a los degradados de los pasos 3/7 ni al all-fail de la cascada.

Project: Comway site (comway-FINAL)
Author: Reteia Team
License: MIT

# FILES

- Source: `assistant/src/orchestrator.ts`
- Related: `assistant/src/schema.ts` (AssistantAnswer + validacion),
  `assistant/src/master-prompt.ts` (master prompt versionado),
  `assistant/src/llm.ts` (cascade), `assistant/src/indexer.ts`
  (retrieve/buildContext), `assistant/src/sessions.ts` (rate limit +
  historial), `assistant/src/server.ts` (ruta POST /api/chat),
  `assistant/src/orchestrator.test.ts`
- Widget: `src/components/AiFirstWidget.astro` (render del Answer)

# SEE ALSO

- [assistant-indexer.ts](assistant-indexer.md)
- [assistant-widget.ts](assistant-widget.md)
- [assistant-lead-capture.ts](assistant-lead-capture.md)
- [assistant-deploy.ts](assistant-deploy.md) — deploy GoDaddy del servicio + CORS + health gate
