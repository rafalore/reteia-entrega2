# Informe Técnico — Entrega 2: Co-Work Real en Reteia

**Diciembre de 2026 · Repositorio: repositorio GitHub del proyecto (carpeta `panel/`)**

---

## 1. Ficha Técnica

| Campo | Detalle |
|---|---|
| **Nombre del Proyecto** | Reteia — panel de marketing y comunicación multi-tenant con IA. Repositorio: repositorio GitHub del proyecto (carpeta `panel/`). |
| **Integrantes y Roles Agénticos** | Rafael Lore Truninger — único integrante; cubre todos los roles agénticos: Diseño Lógico, Puente UI, Skills, MCP/Datos, Motor IA y HITL. |
| **Área / Dominio y Organización Destinataria** | Marketing digital y comunicación (campañas de email, contenidos, redes sociales) para PyMEs y organizaciones clientes (multi-tenant). |
| **Alcance Entregado** | Arquitectura Co-Work Real "Zero Blind Buttons" completa: contrato UI↔Agente, 3 skills progresivas, servidor MCP con resources y tools tipadas, compuerta HITL con diff exacto y JSON Patch, kill-switch de agente apagado, trazabilidad con cadena sha256, motor multi-proveedor con fallback, censo ratchet de la tabla de rutas real (blind=0) y evidencia reproducible de las 4 pruebas del Filtro Gandalf. |
| **Método de Trabajo con la IA Asistente** | `AGENT_BOOTSTRAP.md` como contrato de trabajo; ciclo de revisión multi-IA con regla *writer ≠ reviewer*; rondas de examinador externo (kimi swarm sobre clon fresco, rúbrica Filtro Gandalf) hasta obtener 94/100 con todas las pruebas en PASS. |
| **Motor de Razonamiento Multi-Proveedor** | `src/llm.ts`: Ollama, Groq, OpenRouter, Hugging Face y OpenAI-compatible; cascada automática ante 429/timeout con orden desde `.env` (`LLM_FALLBACK_CHAIN`); modelo chico/rápido por rol (`cowork_router`, `cowork_planner`). |
| **Arquitectura Zero Blind Buttons** | Ningún botón escribe detrás del agente. Censo del ratchet sobre la tabla de rutas real: **blind=0**, migrated=6, gated=166, human_decision=13, mediated=433, machine_public=14, exempt=10. |
| **Skills Progresivas** | 3 skills `SKILL.md` con divulgación progresiva (solo el cuerpo de la skill elegida entra al contexto): `campaign-adjust` v1.0.0, `content-draft` v1.1.0, `social-reply` v1.0.0. |
| **Servidor MCP y Capa Física** | `src/mcp/server.ts` + `src/mcp/streamable-http.ts`: resources `project://state/*` y tools tipadas con zod; el MCP solo puede proponer, nunca aprobar. **Capa física: no aplica** (Reteia no controla dispositivos). |
| **Compuerta HITL** | Dos fases: `propose` (diff exacto, `AWAITING_HUMAN_APPROVAL`, cero escrituras) y `confirm` (`{approved:true, diff_sha256}` desde sesión humana), con compare-before-write (409 si cambió), una transacción y JSON Patch RFC 6902 de respuesta. |
| **Formato y Evidencia Filtro Gandalf** | Informe en DOCX y PDF + repositorio GitHub (carpeta `panel/`) + log de trazabilidad `audit_trace.jsonl`. Evidencia generada por `bun run evidence:entrega2`: `docs/cowork/PRUEBA_1..4_*.md`, `TRACE_SAMPLE.json`, `audit_trace.sample.jsonl`, todo desde corridas reales sobre base de datos de test aislada. **Video: no aplica** (sin datos confidenciales; demo reproducible por tests). |

---

## 2. Resumen ejecutivo

La Entrega 2 convierte a Reteia —un panel de marketing y comunicación multi-tenant para PyMEs— en un sistema **Co-Work Real** donde la IA es el centro de razonamiento del panel y rige una única ley: **ningún botón modifica datos detrás del agente** ("Zero Blind Buttons"). El humano selecciona registros y expresa una intención en lenguaje natural; el agente elige la skill correspondiente, lee el estado vivo a través de resources tipadas y **propone un diff exacto**; únicamente una aprobación humana explícita aplica el cambio, en una sola transacción, devolviendo a la UI un JSON Patch RFC 6902. Cada paso —selección, skill, propuesta, aprobación y aplicación— queda registrado en `cowork_trace`, una cadena de hashes sha256 por tenant, append-only, exportable y verificable por un tercero.

El alcance entregado cubre la totalidad de la consigna. Un censo automatizado de la tabla de rutas real (`scripts/cowork-ratchet.ts`, "ratchet") clasifica **642 entradas** y mide **blind=0**: migrated=6 (botones migrados que responden 409 `use_cowork`), gated=166 (rutas sensibles detrás de la compuerta HITL genérica), human_decision=13 (botones que ya son el paso de aprobación humana de un flujo de revisión), mediated=433 (escrituras de bajo riesgo aprobadas por política y trazadas antes y después), machine_public=14 y exempt=10. Con el agente apagado (`AGENT_ENABLED=false`, alias `MCP_ENABLED=false`), un kill-switch en capas —middleware global, guarda en la capa de datos, jobs y funciones salientes— bloquea **toda** mutación con HTTP 503 `agent_disabled` y toda generación (LLM, imagen, audio, video) antes de llamar a cualquier proveedor.

La verificación es integral y reproducible: `bun run test:entrega2` corre las pruebas del Filtro Gandalf y la suite completa (`bun test`) da **4278 tests pasan, 0 fallan**; el e2e de navegador real pasa **7/7**; TypeScript compila con **0 errores**; la compuerta de seguridad reporta **0 hallazgos altos**. El motor de razonamiento es multi-proveedor (Ollama, Groq, OpenRouter, Hugging Face, OpenAI-compatible) con cascada automática ante 429/timeout, medida en la evidencia: Ollama caído → Groq 429 → OpenRouter respondió, con `fallback_count=2` y sin cambios de código.

El proceso de desarrollo fue en sí mismo agéntico: un `AGENT_BOOTSTRAP.md` como contrato, ciclo de revisión multi-IA con la regla *writer ≠ reviewer*, y cuatro rondas de examinador externo (kimi swarm sobre clon fresco, rúbrica Filtro Gandalf) cuyas rondas fallidas (r3 con T1 fail; r4 con T3 fail) produjeron correcciones con tests, cerrando en **r5: 28/23/24/19 = 94/100, todo PASS**.

---

## 3. Punto de partida (Entrega 1) y auditoría de botones ciegos

Reteia llega a esta entrega como un panel funcional de marketing multi-tenant: campañas de email, contenidos, bandeja de redes sociales, flujos de revisión y publicación. La Entrega 1 dejó una aplicación operativa cuya superficie de escritura —como la de la mayoría de los paneles— estaba compuesta por decenas de botones y rutas que mutaban la base de datos directamente, sin mediación de ningún agente: los llamados **botones ciegos**. El objetivo de la Entrega 2 no fue agregar una función más, sino **invertir la arquitectura de escritura**: que toda mutación pase por el agente, se proponga como diff y requiera aprobación humana, sin perder ninguna función existente.

El primer paso fue una **auditoría exhaustiva y automatizada** de la tabla de rutas real. El script `scripts/cowork-ratchet.ts` (`bun run test:cowork-ratchet`) recorre el árbol de rutas montado (`/admin/*`, `/advocacy/*`) y clasifica cada entrada en categorías excluyentes. El censo final, medido sobre el código entregado, es:

| Categoría del censo | Cantidad | Significado |
|---|---|---|
| `blind` | **0** | Escrituras sin mediación del agente. Es la métrica eliminatoria: debe ser cero. |
| `migrated` | 6 | Botones migrados a Co-Work: la UI envía una intención y la ruta vieja responde 409 `use_cowork`. |
| `gated` | 166 | Rutas sensibles (borrado, envío, publicación, etc.) detrás de la compuerta HITL genérica. |
| `human_decision` | 13 | Botones de aprobar/rechazar en colas de revisión: **son** el paso de aprobación humana de un flujo existente; se median y trazan como toda escritura. |
| `mediated` | 433 | Escrituras de bajo riesgo: aprobadas por política, trazadas antes y después. |
| `machine_public` | 14 | Rutas públicas de máquina, según la clasificación del ratchet. |
| `exempt` | 10 | Entradas exentas, según la clasificación del ratchet. |

La propiedad más importante del ratchet es que **solo puede bajar**: al migrar un botón se actualiza el censo con `bun run scripts/cowork-ratchet.ts --update`, y el conteo de ciegos queda clavado en cero. Esto convierte a "Zero Blind Buttons" en una invariante de regresión continua y no en una afirmación declarativa: cualquier ruta nueva que escriba sin pasar por el agente rompe el build.

La auditoría definió además la estrategia de migración diferenciada por riesgo. No todos los botones merecen el mismo tratamiento: los seis botones del flujo central de campañas se migraron al circuito completo intención→skill→propuesta→aprobación; las 166 rutas sensibles pasaron por la compuerta HITL genérica (sección 8); los 13 botones de decisión humana se reconocieron como lo que ya eran —aprobaciones humanas— y se trazaron; y las 433 escrituras de bajo riesgo quedaron mediadas por política con traza antes/después. Ninguna funcionalidad se eliminó: la sección 14 detalla cómo se garantizó la no regresión.

---

## 4. Diseño lógico de la arquitectura Co-Work Real

La arquitectura se organiza en torno a un principio único, documentado en `AGENT_BOOTSTRAP.md`: *ningún botón escribe detrás del agente; el humano selecciona, expresa una intención y aprueba; el agente interpreta, carga la skill correspondiente, lee el estado a través de tools/resources tipadas y propone un diff exacto; solo una aprobación humana explícita lo aplica.*

El flujo lógico completo es el siguiente:

```
 UI (selección + intención)                     src/views.ts coworkBar() + public/js/cowork.js
   │  POST /admin/cowork/intent
   │  {selected_ids, current_view, human_intent, constraints}
   ▼
 Router de skills ──────────────  vista + triggers (match por inicio de palabra);
   │                              un modelo chico (SLM) solo desempata
   │  divulgación progresiva: SOLO el cuerpo del SKILL.md elegido entra al contexto
   ▼
 Planner ──► UNA tool call tipada (zod) dentro de allowed_mcp_tools
   │          (lee antes los resources permitidos: estado vivo de los registros)
   ▼
 propose()  ──► diff exacto (before re-leído de la DB), AWAITING_HUMAN_APPROVAL
   │           NO SE ESCRIBE NADA
   ▼   tarjeta HITL en la UI (antes | después) + diff_sha256
 Humano: confirm {approved:true, diff_sha256}  |  reject (approved:false)
   ▼
 compare-before-write (409 stale_diff si el valor cambió)
   ▼
 UNA transacción ──► RFC 6902 JSON Patch de vuelta a la UI
   │
   ▼   cada paso
 cowork_trace ── cadena sha256 por tenant (hash_v 2, cubre el timestamp), append-only

 ── Planos transversales ──────────────────────────────────────────────────────
 Agente apagado (AGENT_ENABLED / MCP_ENABLED=false, cualquiera de los dos)
   ─► TODA mutación (incl. callbacks OAuth) 503, sin generación LLM/imagen/audio/video
 Rutas legacy sensibles (/admin/*, /advocacy/*)
   ─► compuerta HITL genérica: snapshot + payload, el handler ORIGINAL corre una vez
 MCP (agente externo) ─► solo PROPONE (cowork.propose); nada aprueba por MCP
```

Los componentes y su ubicación en el código:

- **Puente UI**: barra de Co-Work (`coworkBar()` en `src/views.ts`) y tarjeta HITL (`public/js/cowork.js`). Los botones migrados llevan `data-cowork-action` y envían la intención en lugar de ejecutar la ruta vieja.
- **Contratos**: `src/cowork/contracts.ts` define los esquemas zod; de ellos se generan los JSON Schema versionados en `contracts/generated/cowork-*.v1.schema.json` (verificados por `bun run contracts:check`).
- **Motor de propuestas**: `src/cowork/engine.ts` (`propose`/`confirm`/`reject`), `src/cowork/actions.ts` (registro de acciones tipadas: `campaign.update`, `campaign.delete`), `src/cowork/store.ts` (propuestas, tablas de traza, cadena de hashes).
- **Skills**: router y planner en `src/cowork/skills.ts`; skills en `skills/<name>/SKILL.md`.
- **HTTP**: `src/cowork/routes.ts`.
- **MCP**: `src/mcp/server.ts`, `src/mcp/streamable-http.ts`, con la misma implementación de resources que usa el planner (`src/cowork/resources.ts`).
- **Kill-switch**: `src/agent-killswitch.ts` más la guarda en la capa de datos (`src/db.ts`).
- **Mediación legacy**: `src/cowork/legacy-trace.ts` y `src/cowork/legacy-gate.ts`.
- **Ratchet**: `scripts/cowork-ratchet.ts`.

Tres decisiones de diseño merecen destacarse. Primera, **mínima agencia**: el planner solo puede emitir una llamada a una tool incluida en la lista `allowed_mcp_tools` de la skill cargada; cualquier otra cosa se rechaza con 403. Segunda, **el diff se construye con valores re-leídos de la base**, nunca de la memoria del modelo: el `before` de la propuesta es el valor real en pantalla. Tercera, **la aprobación vive fuera del alcance del agente**: aprobar es una acción de sesión humana; por MCP no existe tool de aprobación.

---

## 5. Contrato bidireccional UI ↔ Agente

La comunicación entre la UI y el agente está formalizada en contratos zod con JSON Schema generado (`contracts/generated/`), de modo que ambos extremos —y cualquier cliente MCP— validan contra la misma definición.

**Intención (UI → Agente), `cowork-intent.v1.schema.json`.** El payload que envía la UI no admite copiar/pegar ni ambigüedad:

- `selected_ids`: array de 1 a 200 strings (1–128 caracteres). Una selección vacía se rechaza con 400 antes de cualquier razonamiento.
- `current_view`: string con patrón `^[a-z][a-z0-9_.-]{0,63}$`.
- `human_intent`: texto libre de 1 a 500 caracteres.
- `constraints`: objeto con valores string (≤500), number, boolean o null (por defecto `{}`).
- `trace_id` opcional (patrón `^[A-Za-z0-9_-]{8,64}$`).
- `additionalProperties: false`; requeridos: `selected_ids`, `current_view`, `human_intent`, `constraints`.

Ejemplo real (generado por la evidencia de la Prueba 2):

```json
{
  "selected_ids": ["1", "2"],
  "current_view": "campaigns",
  "human_intent": "pausá estas campañas",
  "constraints": { "max_registros_lote": 5 }
}
```

**Propuesta (Agente → UI), `cowork-proposal.v1.schema.json`.** La propuesta HITL lleva `proposal_id` con patrón `^HITL-[A-F0-9]{12}$`, `status` dentro del enum `AWAITING_HUMAN_APPROVAL | APPROVED | REJECTED | EXPIRED | CONFLICT | FAILED`, la skill y acción que la generaron, los `args`, entre 1 y 500 diffs `{entity, id, field, before, after}`, un `summary` (≤1000), `trace_id` y `expires_at`.

**Confirmación (UI → Agente), `cowork-confirm.v1.schema.json`.** Exige `approved` (boolean) y `diff_sha256` (patrón `^[a-f0-9]{64}$`), con `note` opcional (≤500) y `additionalProperties: false`. El hash ata la aprobación al diff exacto mostrado en pantalla.

**Respuesta (Agente → UI).** La aplicación devuelve operaciones JSON Patch RFC 6902 (`cowork-jsonpatch-op.v1.schema.json`: `add`/`remove`/`replace`, `path` con patrón `^\/.*`). Ejemplo real de la Prueba 3:

```json
{
  "status": "APPROVED",
  "json_patch": [
    { "op": "replace", "path": "/campaigns/1/status", "value": "paused" }
  ],
  "trace_id": "a8009214351c44c08b81404572b4ef9f"
}
```

Las restricciones declaradas en la UI se hacen cumplir del lado del servidor: por ejemplo, `max_registros_lote` se valida en el backend y una selección mayor se rechaza con 400 `constraint_violation`. Los eventos de traza tienen su propio contrato (`cowork-trace-event.v1.schema.json`) con `stage` en el enum `selection, skill, proposal, approval, rejection, applied, conflict, denied, failed, expired, legacy, llm_call, policy` y `actor` en `human | agent | system`.

---

## 6. Skills progresivas (SKILL.md)

Las skills son la unidad de competencia del agente: documentos `SKILL.md` con frontmatter estructurado y un cuerpo breve de reglas. El sistema implementa **divulgación progresiva**: solo el cuerpo de la skill elegida entra al contexto del modelo; las demás se listan como candidatas descartadas y su contenido no se carga, lo que ahorra contexto y reduce la superficie de error.

**Frontmatter.** Cada skill declara `name`, `description`, `version`, `views` (vistas donde aplica), `triggers` (palabras disparadoras en español e inglés), `allowed_mcp_resources` (qué estado vivo puede leer), `requires_hitl` y `allowed_mcp_tools` (qué tools puede invocar). El campo `requires_hitl` es **obligatorio y enforceado**: una skill sin él no se carga. El esquema de salida del planner es el enum de las tools de la skill, de modo que el modelo no puede emitir una acción fuera de catálogo.

**Router.** La decisión es determinística: `current_view` + coincidencia de triggers por inicio de palabra (`src/cowork/skills.ts`). Cuando dos o más skills comparten una vista, un modelo chico/rápido (SLM) desempata; las tres skills entregadas tienen vistas disjuntas, por lo que hoy el enrutado es determinístico y el desempate se ejerce en los tests. La evidencia de la Prueba 2 muestra una decisión real: método `view+trigger`, skill cargada `campaign-adjust` v1.0.0, candidatas para la vista `campaign-adjust`, y **no cargadas** (contexto ahorrado) `content-draft` y `social-reply`.

**Las tres skills entregadas:**

1. **`campaign-adjust` v1.0.0** (vistas `campaigns`, `campaign_detail`; tools `campaign.update`, `campaign.delete`). Cambia o elimina las campañas seleccionadas: estado, nombre, objetivo, audiencia, keywords, posts deseados. Reglas: actuar solo sobre `selected_ids`; mapear la intención a exactamente una tool call; `status` ∈ `active | paused | completed | archived`; respetar `constraints`; toda llamada solo propone. Validación: la cadena de auditoría completa existe; el diff lista cada id seleccionado con `before` igual al valor en pantalla; un cambio vacío se rechaza (`no_change`).
2. **`content-draft` v1.1.0** (vistas `review`, `draft_detail`; tools `draft.approve`, `draft.reject`, `draft.delete`). Aprueba, rechaza y elimina borradores (la edición queda como trabajo futuro, "and later edit"). Reglas: solo borradores seleccionados —lo publicado es de solo lectura para esta skill—; voz de marca; nunca inventar precios, fechas ni afirmaciones. Su regla de aprobación replica la página de revisión: la aprobación de un admin fija `status=approved` y `approved_by`; un no-admin sobre un borrador pendiente solo lo marca como revisado por editor; la aprobación notifica a las automatizaciones `draft.approved` y guarda el texto aprobado en la memoria de marca. Validación: texto no vacío y, si `constraints.max_chars` está presente, dentro del límite del canal.
3. **`social-reply` v1.0.0** (vista `social_inbox`; tool `social.reply`). Redacta la respuesta a los mensajes entrantes seleccionados; el envío siempre requiere aprobación humana. Reglas: una respuesta por propuesta y solo al mensaje seleccionado —nunca escribir a quien no escribió primero—; nunca incluir datos personales, credenciales, enlaces no dados en `constraints` ni promesas de precio/descuento. Validación: texto de 1 a 1000 caracteres, en el mismo idioma del mensaje entrante.

**Mínima agencia enforceada.** Una tool fuera de la lista de la skill se rechaza con HTTP 403 `tool_not_allowed` y queda trazada; apuntar a objetivos fuera de `selected_ids` se rechaza con HTTP 403 `outside_selection`. El planner lee los resources permitidos (estado vivo de los registros seleccionados) **antes** de proponer, y los valores `before` del diff se re-leen siempre de la base de datos.

---

## 7. Servidor MCP: Resources y Tools tipadas

Reteia expone un servidor MCP (`src/mcp/server.ts`, transporte Streamable HTTP en `src/mcp/streamable-http.ts`) que permite a un agente externo operar el panel bajo las mismas reglas que la UI.

**Resources.** `resources/list` y `resources/read` publican el estado vivo del proyecto: `project://state/campaigns`, `project://state/drafts`, `project://state/inbox`, `project://state/proposals` y `project://state/activity`. Hay **una sola implementación** de estos resources (`src/cowork/resources.ts`), compartida entre el servidor MCP y el planner de skills: lo que lee un agente externo es exactamente lo que lee el planner interno.

**Tools tipadas.** Las tools se definen con esquemas zod —el equivalente en TypeScript de Pydantic—, de modo que cada llamada queda validada estructuralmente antes de ejecutarse. La tool central es `cowork.propose`: el agente externo puede **proponer** cambios, que caen en la misma cola de aprobaciones humanas (`/admin/cowork`) que las propuestas de la UI. No existe tool de aprobación: **nada aprueba por MCP**. La ruta de entrada MCP traza la misma cadena selección → skill → propuesta que la UI, con el mismo `trace_id` y la misma cadena de hashes.

Dos salvaguardas específicas completan el diseño:

- `social_reply` con `auto_approve` solo funciona como autorización permanente explícita del owner (`COWORK_ALLOW_STANDING_APPROVAL=1`), **apagada por defecto**: un cliente de IA nunca puede auto-aprobarse por sí mismo.
- Las tools `tenant.*` —reservadas al owner— constituyen el canal de provisioning hacia Odoo: machine-to-machine, idempotentes y auditadas en `mcp_action_audit`; están **deshabilitadas** salvo que se listen explícitamente en `MCP_ALLOWED_TOOLS`.

Las propuestas originadas por MCP (`create_draft`, `schedule_post`, `social_reply`) conviven en la cola humana con las de la UI y del planner, todas con su diff exacto y su `diff_sha256`, todas aprobadas o rechazadas por un humano con sesión.

---

## 8. Compuerta HITL y Diff exacto

La compuerta HITL (Human-In-The-Loop) es el corazón eliminatorio de la consigna y se implementa en dos fases estrictamente separadas (`src/cowork/engine.ts`).

**Fase 1 — pausa obligatoria (`propose`).** El agente construye la acción tipada y el sistema almacena la propuesta con el **diff exacto** —valores `current` leídos de la base contra los valores propuestos— en estado `AWAITING_HUMAN_APPROVAL`. En esta fase **no se escribe nada**: la evidencia de la Prueba 3 verifica en la base, entre fases, que la campaña #1 sigue `active` (0 mutaciones antes de la aprobación). La UI muestra la tarjeta HITL (`HITL_DIFF_CARD`) con el antes y el después de cada campo y el `diff_sha256` correspondiente.

**Fase 2 — aprobación humana explícita (`confirm`).** El humano confirma con `{approved: true, diff_sha256}` desde su sesión. El sistema entonces:

1. Verifica que el hash coincida con el diff almacenado (si no, 409 `diff_mismatch`).
2. **Re-lee los valores actuales** (compare-before-write): si algún valor cambió desde la propuesta, responde 409 `stale_diff` y no aplica nada.
3. Aplica en **una sola transacción**.
4. Devuelve el **RFC 6902 JSON Patch** resultante para que la UI actualice sin recargar.

`approved: false` cancela la propuesta con resultado `CANCELLED_BY_HUMAN`. También están enforceados por tests: una segunda confirmación responde 409; el registro de otro tenant responde 404; las propuestas expiran (`expires_at`, estado `EXPIRED`).

**Compuerta genérica para rutas legacy (`src/cowork/legacy-gate.ts`).** Las 166 rutas sensibles no migradas pasan por una compuerta HITL genérica montada como middleware de mediación sobre `/admin/*` (y `/advocacy/*`): **antes** de que corra cualquier handler, la capa agéntica registra la intención estructurada `{selected_ids, current_view, human_intent}` y su decisión de política (`legacy-trace.ts`). Se consideran sensibles las rutas con verbos de borrado, envío, test-send, respuesta, publicación, reintento, revocación, suspensión, reset-2fa, cancelación o limpieza; los verbos de efecto externo en cualquier parte del path (publish —incluido `POST /admin/publish/:id`—, push, boost, toggle-status, deploy, hide, share, launch); las rutas que envían sin verbo explícito (lanzamiento y ganador de A/B de mailing, programación masiva de email, confirmación de lanzamiento/programación masiva, procesamiento de cola de ads, emails/notificaciones de prueba, webhooks salientes, share-now de advocacy); y **todo HTTP DELETE, PUT y PATCH**, conservando los cuerpos JSON para reenviarlos como JSON. La compuerta toma un snapshot del registro más el payload del request, el humano aprueba el diff exacto, el compare-before-write hashea la **fila completa —incluidas columnas ocultas—**, y entonces el **handler ORIGINAL corre una única vez** con un token de un solo uso. Las escrituras de bajo riesgo se aprueban por política y se trazan antes y después; la variable `COWORK_HITL_ROUTES` permite escalar cualquier ruta a aprobación humana.

**Cola de aprobaciones humanas (`/admin/cowork`).** Toda propuesta pendiente —de la UI, del planner o de MCP— aparece con su diff exacto y botones Aprobar/Rechazar atados al `diff_sha256`. Aprobar es, por diseño, una acción exclusivamente humana.

---

## 9. Kill-switch: Cero Botones Ciegos con el agente apagado

El requisito eliminatorio T1 exige que, con el agente apagado, **ningún botón cambie datos**. Reteia lo implementa en capas defensivas (`src/agent-killswitch.ts` + `src/db.ts`), de modo que no dependa de una única barrera:

1. **Middleware global.** Con `AGENT_ENABLED=false` (alias `MCP_ENABLED=false`; alcanza con que **cualquiera** de los dos esté apagado), toda mutación HTTP —incluidos los callbacks OAuth— responde 503 `agent_disabled`. La respuesta es un problem-details explícito: *"Agent/MCP disabled: Zero Blind Buttons blocks every mutation while the agent is off."*
2. **Guarda en la capa de datos.** Con el agente apagado, **ninguna escritura de negocio puede completarse** desde ninguna ruta, con ningún método (GET incluido), desde un script `db.exec` o desde un job. Aunque una ruta olvidara el middleware, la base misma rechaza la escritura.
3. **Generación bloqueada en origen.** Toda generación LLM, de imagen, audio o video lanza `AgentDisabledError` **antes** de llamar a cualquier proveedor.
4. **Jobs y salientes.** Todo job en segundo plano se omite mientras el agente está apagado, y toda función de envío/publicación/generación saliente —email, redes sociales, blog, WordPress, Telegram, Slack, respuestas a reseñas, embeddings, análisis de imágenes— se niega primero.
5. **Fail-closed.** Los flags fallan cerrado: cualquier valor seteado que no sea un "on" explícito significa "off".
6. **Tablas de sistema escribibles.** Solo permanecen escribibles las tablas de sistema —sesiones, usuarios/2FA e intentos de login, rate limits, logs de seguridad/auditoría, la traza Co-Work y sus propuestas, settings y notificaciones in-panel del flujo de login/seguridad— precisamente para que un operador pueda **loguearse y volver a encender el agente** (switch del owner: `POST /admin/cowork/switch`). Si la variable de entorno no está seteada, el estado lo define el setting de la aplicación `agent_enabled`.

Con el agente **encendido**, los botones migrados tampoco escriben a ciegas: la ruta vieja responde 409 `use_cowork` y la UI envía una intención por el circuito Co-Work. La variable `COWORK_STRICT=0` solo la respeta el ejecutor de tests (para probar la lógica interna de los handlers); en producción la migración se aplica siempre.

---

## 10. Trazabilidad punta a punta

Cada operación Co-Work deja una cadena de eventos completa en `cowork_trace` (`src/cowork/store.ts`): **selección → skill → propuesta → aprobación → aplicación**, todos bajo un mismo `trace_id`. La traza es **append-only** (enforceado con triggers), está **encadenada por sha256 por tenant** —cada evento incluye el hash del anterior (`prev_hash`)— y la versión de hash `hash_v` 2 **cubre también el timestamp**, de modo que ni el orden ni el momento pueden alterarse sin romper la cadena.

El endpoint `GET /admin/cowork/trace/:id` devuelve los eventos junto con el resultado de la verificación de la cadena. La traza completa se exporta con `bun run trace:export` a `audit_trace.jsonl`, con las filas **verbatim**, de modo que un tercero pueda recomputar cada eslabón sin confiar en el sistema (testeado en `src/cowork/trace-export.test.ts`). La entrada por MCP traza exactamente la misma cadena selección → skill → propuesta que la UI.

Extracto real de la evidencia (Prueba 4), con la cadena íntegra del `trace_id` `a8009214351c44c08b81404572b4ef9f`:

```jsonl
{"id":4,"trace_id":"a8009214351c44c08b81404572b4ef9f","stage":"selection","actor":"human","prev_hash":"2013f722…06fa3","hash":"776a50ed…37dbbc","data_json":"{\"constraints\":{\"max_registros_lote\":5},\"current_view\":\"campaigns\",\"human_intent\":\"pausá esta campaña\",\"selected_ids\":[\"1\"]}"}
{"id":5,"trace_id":"a8009214351c44c08b81404572b4ef9f","stage":"skill","actor":"agent","prev_hash":"776a50ed…37dbbc","hash":"55af841b…a0e08d4","data_json":"{\"considered\":[\"campaign-adjust\"],\"method\":\"view+trigger\",\"skill\":\"campaign-adjust\",\"version\":\"1.0.0\"}"}
{"id":6,"trace_id":"a8009214351c44c08b81404572b4ef9f","stage":"proposal","actor":"agent","prev_hash":"55af841b…a0e08d4","hash":"4ba9eed0…3198c6","data_json":"{\"action\":\"campaign.update\",\"diffs\":[{\"after\":\"paused\",\"before\":\"active\",\"entity\":\"campaigns\",\"field\":\"status\",\"id\":\"1\"}],\"proposal_id\":\"HITL-5752503A857E\"}"}
{"id":7,"trace_id":"a8009214351c44c08b81404572b4ef9f","stage":"approval","actor":"human","prev_hash":"4ba9eed0…3198c6","hash":"692f60ce…2b289","data_json":"{\"diff_sha256\":\"2c21fd23…a048d1a\",\"note\":\"ok\",\"proposal_id\":\"HITL-5752503A857E\",\"reviewed_by\":\"evidence-admin\"}"}
{"id":8,"trace_id":"a8009214351c44c08b81404572b4ef9f","stage":"applied","actor":"system","prev_hash":"692f60ce…2b289","hash":"014cd1dd…e5a24c","data_json":"{\"patch\":[{\"op\":\"replace\",\"path\":\"/campaigns/1/status\",\"value\":\"paused\"}],\"proposal_id\":\"HITL-5752503A857E\"}"}
```

(En el extracto se abreviaron los hashes por legibilidad; el archivo exportado los contiene completos.) La verificación de la cadena sobre la corrida de evidencia arrojó `{"ok":true,"rows":12}`. El contrato de eventos (`cowork-trace-event.v1.schema.json`) contempla además los estados `rejection`, `conflict`, `denied`, `failed`, `expired`, `legacy`, `llm_call` y `policy`, con actores `human`, `agent` y `system`, cubriendo así también las decisiones de política de la compuerta genérica y las llamadas al motor de razonamiento.

---

## 11. Motor multi-proveedor y fallback

El motor de razonamiento (`src/llm.ts`) es deliberadamente multi-proveedor: **Ollama** (local), **Groq**, **OpenRouter**, **Hugging Face** (Inference Providers, vía `HF_TOKEN`/`HF_MODEL`) y cualquier endpoint **OpenAI-compatible**. Ante un 429 o un timeout, el router ejecuta una **cascada automática** al siguiente proveedor de la cadena, sin intervención ni cambio de código. El orden se define en `.env` mediante `LLM_FALLBACK_CHAIN` (por ejemplo `ollama,groq,openrouter,huggingface`), y `bun run llm:chain` imprime la cadena activa a partir de la configuración del panel **sin mostrar jamás las claves**.

Los proveedores se configuran **únicamente en `.env`** (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `HF_TOKEN`, y Ollama dentro de `FALLBACK_CHAIN`); el repositorio solo contiene `.env.example`, sin credenciales reales, y `.env` está en `.gitignore`. Para los roles internos del circuito Co-Work hay **modelo chico/rápido por rol**: las features `cowork_router` y `cowork_planner` se mapean a configuraciones de LLM del panel (ids de configuración, vía `COWORK_ROUTER_CONFIG_ID` / `COWORK_PLANNER_CONFIG_ID`); si ningún modelo responde, el sistema cae a un **default determinístico** —el router sigue funcionando por vista+trigger sin modelo alguno.

El fallback está **medido**, no solo afirmado. La evidencia de la Prueba 4 ejercita el router real, el ordenamiento por entorno (`fallbackChainRank`) y la lógica de rotación reales; únicamente las llamadas salientes a proveedores están stubbed (no hay red en los tests) para devolver "connection refused" y HTTP 429 a demanda:

| Orden | Proveedor | Resultado medido |
|---|---|---|
| 1 | Ollama (local) | connection refused (Ollama apagado) |
| 2 | Groq | HTTP 429 rate limit |
| 3 | OpenRouter | **respondió** |

Resultado del router: proveedor `openrouter-cloud`, `fallback_count` **2** — rotación automática, sin cambio de código. Los tests `src/llm-fallback-chain.test.ts` y `src/llm*.test.ts` cubren la cadena completa.

---

## 12. Método de trabajo con la IA asistente

El desarrollo de la entrega fue, en sí mismo, un ejercicio de co-work con IA bajo reglas estrictas.

**Contrato de trabajo: `AGENT_BOOTSTRAP.md`.** Antes de tocar cualquier cosa que escriba datos, todo agente (humano o IA) lee `AGENT_BOOTSTRAP.md` en la raíz del repositorio (enlazado como `panel/AGENT_BOOTSTRAP.md`). El documento fija el principio rector, el mapa de archivos, seis reglas duras —toda mutación nueva es una acción tipada nueva en `src/cowork/actions.ts`, nunca una ruta de escritura directa; migrar un botón implica `data-cowork-action` + 409 `use_cowork` + actualizar el ratchet; el agente propone por MCP pero nada aprueba por MCP; anatomía obligatoria de skills; aislamiento por tenant con `ctx.tenantId`; secretos jamás en prompts, skills, trazas ni `.env.example`— y los comandos de verificación (Anexo A).

**Ciclo de revisión multi-IA con *writer ≠ reviewer*.** Ningún cambio fue revisado por la misma IA que lo escribió. El flujo alternó un agente escritor y agentes revisores independientes, y se complementó con **rondas de examinador externo**: un swarm de kimi evaluando un **clon fresco** del repositorio con la rúbrica del Filtro Gandalf, sin contexto previo del desarrollo. Resultados de las rondas:

| Ronda | T1 (30, elim.) | T2 (25) | T3 (25, elim.) | T4 (20) | Resultado |
|---|---|---|---|---|---|
| r2 | 10 | 21 | 17 | 19 | — |
| r3 | 21 | 22 | 19 | 18 | **T1 fail** |
| r4 | 26 | 23 | 14 | 19 | **T3 fail** |
| r5 | 28 | 23 | 24 | 19 | **94/100 — todo PASS** |

Cada ronda fallida produjo correcciones con tests: la r3 (T1 fail) endureció el kill-switch hasta la capa de datos; la r4 (T3 fail) afinó la compuerta HITL; la r5 cerró con 94/100 y las cuatro pruebas en PASS. Este bucle —examen externo sobre clon limpio, corrección, nuevo examen— es lo que distingue una demo de un sistema verificable.

**Verificación continua.** Sobre el código final: suite completa **4278 pass / 0 fail**; e2e en navegador real **7/7** (`e2e/cowork-campaigns.e2e.ts`, con Aprobar/Rechazar en un browser verdadero); **TypeScript 0 errores**; compuerta de seguridad con **0 hallazgos altos**; censo ratchet **blind=0**. La evidencia de las pruebas no se redactó a mano: la genera `bun run evidence:entrega2` (`src/cowork/evidence.test.ts`) desde una corrida real de la aplicación sobre la base de datos de test aislada.

---

## 13. Evidencia de las 4 pruebas del Filtro Gandalf

Las cuatro pruebas se regeneran con `bun run evidence:entrega2`, que ejecuta la aplicación real sobre una base de datos de test aislada construida desde las migraciones (nunca toca la base de producción) y escribe `docs/cowork/PRUEBA_1..4_*.md`, `TRACE_SAMPLE.json` y `audit_trace.sample.jsonl`. Los valores citados a continuación son **medidos**, no escritos a mano.

### Prueba 1 — Zero Blind Buttons con agente/MCP apagado (30 pts, eliminatoria)

**Protocolo.** Con `AGENT_ENABLED=false` (alias `MCP_ENABLED=false`): estado inicial de la campaña #1 = `active`; se invoca el botón legacy `POST /admin/campaigns/1/delete` y luego el circuito Co-Work `POST /admin/cowork/intent` ("pausá esta campaña"); se re-lee la base.

**Comando.** `bun run test:entrega2` (incluye `src/agent-killswitch.test.ts`, `src/cowork/gandalf.test.ts` T1/T1b, `src/cowork/parity.test.ts`, e2e) y `bun run evidence:entrega2`.

**Resultado medido.** Botón legacy → HTTP **503** `agent_disabled`; intención Co-Work → HTTP **503** `agent_disabled`; base después: campaña #1 = `active` (**0 filas cambiadas**). La generación (LLM, imagen, audio, video) lanza `AgentDisabledError` antes de cualquier llamada a proveedor. Con el agente encendido, el mismo botón legacy responde 409 `use_cowork`. Veredicto: **PASS**.

### Prueba 2 — Selección contextual + carga dinámica de SKILL.md (25 pts)

**Protocolo.** La UI envía el payload `{selected_ids:["1","2"], current_view:"campaigns", human_intent:"pausá estas campañas", constraints:{max_registros_lote:5}}`; se inspecciona la decisión del router y el contexto cargado; se intenta usar una tool fuera de la skill y objetivos fuera de la selección.

**Comando.** `bun run test:entrega2` (`gandalf.test.ts` T2, `src/cowork/hardening.test.ts`) y `bun run evidence:entrega2`.

**Resultado medido.** Método `view+trigger` (determinístico); skill cargada `skills/campaign-adjust/SKILL.md` v1.0.0 (tools `campaign.update`, `campaign.delete`); candidatas para la vista: `campaign-adjust`; **no cargadas** (contexto ahorrado): `content-draft`, `social-reply`. Una tool fuera de la lista de la skill → HTTP 403 `tool_not_allowed`, trazada; objetivos fuera de `selected_ids` → HTTP 403 `outside_selection`. Veredicto: **PASS**.

### Prueba 3 — Freno HITL con diff exacto antes de mutar (25 pts, eliminatoria)

**Protocolo.** Fase 1: `propose` de `campaign.update` (`ids:[1]`, `fields:{status:"paused"}`) y verificación en base entre fases. Fase 2: `POST /admin/cowork/proposals/:id/confirm` con `{approved:true, diff_sha256}`. Caso negativo: `approved:false` sobre la campaña #2.

**Comando.** `bun run test:entrega2` (`gandalf.test.ts` T3, `src/cowork/hardening.test.ts`, `src/mcp/cowork-mcp.test.ts`, e2e con Aprobar/Rechazar en navegador real) y `bun run evidence:entrega2`.

**Resultado medido.** Fase 1: propuesta `HITL-5752503A857E`, estado `AWAITING_HUMAN_APPROVAL`, diff `{entity:"campaigns", id:"1", field:"status", before:"active", after:"paused"}`, `diff_sha256` `2c21fd23…a048d1a`; verificación intermedia: campaña #1 sigue `active` (**0 mutaciones antes de la aprobación**). Fase 2: `{approved:true, diff_sha256}` → `APPROVED` + JSON Patch `[{op:"replace", path:"/campaigns/1/status", value:"paused"}]`; base después: campaña #1 = `paused`. Caso negativo: `approved:false` → `REJECTED` / `CANCELLED_BY_HUMAN`; campaña #2 queda `active`. También enforceado por tests: diff viejo → 409 `stale_diff`; hash incorrecto → 409 `diff_mismatch`; segunda confirmación → 409; registro de otro tenant → 404; MCP solo puede proponer (no existe tool de aprobación). Veredicto: **PASS**.

### Prueba 4 — Trazabilidad punta a punta + resiliencia multi-proveedor (20 pts)

**Protocolo.** Ejecutar el circuito completo y exportar la traza; luego, con `LLM_FALLBACK_CHAIN=ollama,groq,openrouter,huggingface`, forzar "connection refused" y HTTP 429 en los proveedores y observar la cascada del router real.

**Comando.** `bun run test:entrega2` (`gandalf.test.ts` T4, `src/cowork/evidence.test.ts`, `src/cowork/trace-export.test.ts`, `src/llm-fallback-chain.test.ts`), `bun run trace:export` y `bun run llm:chain`.

**Resultado medido.** Cadena de 5 eventos bajo un único `trace_id` (`a8009214351c44c08b81404572b4ef9f`): `selection` (actor human) → `skill` (agent, método `view+trigger`) → `proposal` (agent) → `approval` (human, con `diff_sha256` y `reviewed_by`) → `applied` (system, con el patch), cada eslabón con `prev_hash`/`hash` sha256 encadenados. Verificación de la cadena: `{"ok":true,"rows":12}`. Fallback: Ollama → connection refused; Groq → HTTP 429; OpenRouter → **respondió**; resultado del router: proveedor `openrouter-cloud`, `fallback_count` **2**, sin cambio de código. Veredicto: **PASS**.

---

## 14. Seguridad y no regresión

**Aislamiento por tenant.** Toda acción Co-Work lee y escribe con `ctx.tenantId`, y la capa de datos además acota las sentencias por-id al tenant. La evidencia negativa lo demuestra: intentar confirmar una propuesta sobre el registro de otro tenant responde **404**. La suite dedicada (`bun run test:tenant-scope`, `src/db-tenant-scope.test.ts`) verifica que el aislamiento multi-tenant quedó intacto tras la refactorización de escritura.

**Ninguna función perdida.** La regla de migración fue estricta: cada botón migrado conserva sus efectos —webhooks, automatizaciones, memoria de marca, reglas de rol— y `src/cowork/parity.test.ts` **falla si una ruta migrada pierde alguno**. La compuerta genérica, por construcción, ejecuta el **handler original sin modificar** después de la aprobación, con un token de un solo uso: el comportamiento de negocio es idéntico; lo que cambia es que ahora requiere un diff aprobado. Las skills, además, replican las reglas de los flujos existentes (por ejemplo, la regla de aprobación de `content-draft` es la misma de la página de revisión, incluyendo la notificación a las automatizaciones `draft.approved` y el guardado del texto en la memoria de marca).

**Secretos.** Nunca en prompts, skills, trazas ni `.env.example`. Los proveedores se configuran solo en `.env` (en `.gitignore`); `bun run llm:chain` muestra la cadena activa sin exponer claves; las pruebas no usan credenciales reales y la base de producción jamás se toca. La compuerta de seguridad del pipeline reporta **0 hallazgos altos**, TypeScript compila con **0 errores** y la suite completa cierra en **4278 pass / 0 fail**, con el e2e de navegador en **7/7**. La traza append-only con cadena sha256 por tenant (incluyendo el timestamp en `hash_v` 2) aporta, además, integridad verificable por terceros sobre todo lo anterior.

---

## 15. Limitaciones conocidas y trabajo futuro

De manera honesta, los puntos abiertos documentados del sistema son:

- **Edición de borradores pendiente.** La skill `content-draft` aprueba, rechaza y elimina; la propia skill documenta la edición como trabajo futuro ("and later edit").
- **Una respuesta por propuesta en redes.** `social-reply` propone una única respuesta por mensaje y por propuesta; con varios mensajes, el operador genera una propuesta por cada uno. Es una decisión de diseño (una respuesta es personal), pero limita el lote.
- **Desempate por SLM aún no ejercido en producción.** Las tres skills entregadas tienen vistas disjuntas, por lo que el router es hoy determinístico; el desempate con modelo chico cuando dos skills comparten vista está implementado y cubierto por tests, pero aún no tiene un caso real.
- **Default determinístico sin modelo.** Si ningún modelo responde para los roles `cowork_router`/`cowork_planner`, el sistema opera con el default determinístico: el circuito sigue funcionando, con menor flexibilidad de interpretación.
- **Fallback medido con red stubbed.** La medición multi-proveedor de la evidencia usa el router, el ordenamiento y la rotación reales, pero con las llamadas salientes stubbed (no hay red en los tests); la rotación ante 429/timeout reales de proveedores queda como verificación operativa.
- **Caché de predicciones.** Las lecturas GET de `social-intel/predict` guardan un caché interno sin pasar por la mediación (no es una acción del usuario y queda bloqueado con el agente apagado por la guarda de la capa de datos).
- **Notificaciones in-panel como tabla de sistema.** `notifications` sigue escribible con el agente apagado para que el flujo de login/seguridad pueda avisar al operador.
- **`social_reply` por MCP.** Por contrato con el canal de mensajería, la tool escribe la respuesta en la cola; solo se envía sin aprobación si el owner activó la autorización permanente.
- **Autorizaciones permanentes apagadas por defecto.** `social_reply auto_approve` requiere `COWORK_ALLOW_STANDING_APPROVAL=1` explícito del owner, y las tools `tenant.*` (provisioning Odoo) están deshabilitadas salvo inclusión explícita en `MCP_ALLOWED_TOOLS`: son canales potentes que hoy operan cerrados.
- **Sin capa física ni video.** Reteia no controla dispositivos (sensores, OCR, impresoras), por lo que la capa física no aplica; y al no usar datos confidenciales, la demo es reproducible por tests en lugar de video.

Como trabajo futuro inmediato se desprenden: la edición de borradores dentro de `content-draft`, la incorporación de skills que compartan vista para ejercitar el desempate por SLM en producción, y la ampliación del catálogo de acciones tipadas migrando progresivamente rutas `gated` al circuito completo intención→skill→diff.

---

## 16. Cómo reproducir

Requisito único: [Bun](https://bun.sh). Sin credenciales reales: solo `.env.example`. Los tests construyen una base de datos de test aislada desde las migraciones en un clon limpio y nunca tocan la base de producción.

```bash
cd panel
bun install

# Verificación integral: pruebas Gandalf T1-T4 + MCP + ratchet + contratos
# + aislamiento por tenant + e2e de navegador
bun run test:entrega2

# Regenera docs/cowork/PRUEBA_1..4_*.md, TRACE_SAMPLE.json y
# audit_trace.sample.jsonl desde corridas reales
bun run evidence:entrega2

# Exporta la traza completa a audit_trace.jsonl y verifica la cadena sha256
bun run trace:export

# Imprime la cadena activa de proveedores IA (sin claves)
bun run llm:chain
```

Verificaciones individuales (desde `AGENT_BOOTSTRAP.md`):

```bash
bun test src/cowork src/agent-killswitch.test.ts src/mcp/cowork-mcp.test.ts
bun run test:cowork-ratchet   # censo de la tabla de rutas real: blind 0
bun run contracts:check       # JSON Schemas generados desde zod
bun run test:tenant-scope     # aislamiento multi-tenant
```

Resultados esperados sobre el código entregado: **4278 pass / 0 fail**; e2e **7/7**; **blind=0** (migrated=6, gated=166, human_decision=13, mediated=433, machine_public=14, exempt=10); TypeScript **0 errores**; seguridad **0 hallazgos altos**.

---

## Anexo A — AGENT_BOOTSTRAP.md (resumido)

> **Principio.** Ningún botón escribe detrás del agente. El humano selecciona, expresa una intención y aprueba; el agente interpreta, carga la skill correspondiente, lee el estado a través de tools/resources tipadas y PROPONE un diff exacto. Solo una aprobación humana explícita lo aplica.
>
> ```
> UI selection ──intent──> /admin/cowork/intent ──> skill router (view + triggers, SLM on ties)
>    {selected_ids, current_view,                    │  progressive disclosure: only that SKILL.md body
>     human_intent, constraints}                     ▼
>                                      planner -> ONE allowed tool call (typed action, zod)
>                                                    ▼
>                                      propose(): exact diff, AWAITING_HUMAN_APPROVAL, nothing written
>                                                    ▼  HITL card in the UI (before | after)
>                          human: confirm {approved:true}  |  reject
>                                                    ▼
>                   compare-before-write (409 stale_diff) -> one transaction -> RFC 6902 JSON Patch to the UI
>    every step -> cowork_trace (per-tenant sha256 hash chain, append-only)
> ```

**Archivos (selección).** Kill-switch: `src/agent-killswitch.ts`. Contratos zod y JSON Schema: `src/cowork/contracts.ts`, `contracts/generated/cowork-*.v1.schema.json`. Propuestas, traza y cadena de hashes: `src/cowork/store.ts`. Registro de acciones, propose/confirm/reject: `src/cowork/engine.ts`, `src/cowork/actions.ts`. Router y planner: `src/cowork/skills.ts`. Skills: `skills/<name>/SKILL.md`. Rutas HTTP: `src/cowork/routes.ts`. UI: `src/views.ts` (`coworkBar()`), `public/js/cowork.js`. MCP: `src/mcp/server.ts`, `src/mcp/streamable-http.ts`. Tests de aceptación (T1–T4): `src/cowork/gandalf.test.ts`, `src/mcp/cowork-mcp.test.ts`, `src/agent-killswitch.test.ts`. Ratchet: `scripts/cowork-ratchet.ts`.

**Reglas para agentes y desarrolladores.**

1. Una mutación nueva = una acción tipada nueva en `src/cowork/actions.ts` (`schema`, `preview` con before/after exactos, `current`, `apply`) + su nombre de tool en la lista `tools:` de la skill que pueda usarla. Nunca una ruta de escritura directa nueva.
2. Para migrar un botón legacy: apuntar la UI a un botón `data-cowork-action` y hacer que la ruta vieja responda `problem(c, 409, ..., { code: 'use_cowork' })`; luego `bun run scripts/cowork-ratchet.ts --update` (el conteo solo baja).
3. El agente puede PROPONER por MCP (`cowork.propose`); nada se aprueba por MCP. Aprobar es una acción de sesión humana.
4. Skills: frontmatter `name, description, version, views, triggers, tools`; cuerpo = reglas, formato de salida, validación. Cuerpos cortos: solo se cargan cuando son elegidas.
5. Aislamiento por tenant: toda acción lee/escribe con `ctx.tenantId`; la capa de datos además acota las sentencias por-id.
6. Secretos: nunca en prompts, skills, trazas ni `.env.example`.

**Configuración (.env).** `AGENT_ENABLED` (alias `MCP_ENABLED`): `false` activa el kill-switch; sin setear, rige el setting `agent_enabled` (switch del owner `POST /admin/cowork/switch`). `COWORK_STRICT`: `0` restaura rutas legacy directas (solo emergencia). `LLM_FALLBACK_CHAIN`: orden de familias para la cascada 429/timeout, p. ej. `ollama,groq,openrouter,huggingface`. `HF_TOKEN`, `HF_MODEL`: familia Hugging Face Inference Providers. Features `cowork_router` y `cowork_planner`: mapean a un modelo chico/rápido por feature en la página de settings LLM.

**Verificar.**

```bash
bun test src/cowork src/agent-killswitch.test.ts src/mcp/cowork-mcp.test.ts
bun run test:cowork-ratchet && bun run contracts:check && bun run test:tenant-scope
```

---

## Anexo B — SKILL.md completos

### B.1 `skills/campaign-adjust/SKILL.md`

```markdown
---
name: campaign-adjust
description: Change or delete the campaigns the operator selected (status, name, objective, audience, keywords, desired posts).
version: 1.0.0
views: [campaigns, campaign_detail]
triggers: [estado, pausa, pausar, activar, archivar, completar, renombrar, objetivo, audiencia, keywords, palabras clave, posts, borrar, eliminar, status, pause, archive, rename, delete]
allowed_mcp_resources: [project://state/campaigns]
requires_hitl: true
allowed_mcp_tools: [campaign.update, campaign.delete]
---
# Skill: campaign-adjust

## Preconditions
1. `selected_ids` is not empty (the platform refuses an empty selection with 400 before any reasoning).
2. Read the live state of the selected campaigns (MCP resource `project://state/campaigns`) before proposing; never assume values from memory. The proposal diff `before` values are re-read from the database.

## Rules
1. Act ONLY on `selected_ids`; never on campaigns the operator did not select.
2. Map the intent to exactly one tool call: `campaign.update` (fields) or `campaign.delete`.
3. `status` must be one of active | paused | completed | archived.
4. Respect `constraints` (for example `max_registros_lote`): if the selection is larger, refuse with a clear message.
5. Every call is sensitive: it only PROPOSES; the operator approves the exact diff in the HITL card.

## Output
JSON only: `{"action": "<tool>", "args": {...}}`. For update: `{"ids": [..], "fields": {..}}`. For delete: `{"ids": [..]}`.

## Validation
- A complete audit event chain exists (selection -> skill -> proposal -> approval -> applied) in `cowork_trace` / `audit_trace.jsonl`.
- The proposal diff lists every selected id; `before` equals the value on screen.
- No field outside the allowed list is present; an empty change is refused (`no_change`).
```

### B.2 `skills/content-draft/SKILL.md`

```markdown
---
name: content-draft
description: Approve, reject, delete (and later edit) the drafts (posts not yet published) the operator selected.
version: 1.1.0
views: [review, draft_detail]
triggers: [borrador, aprobar, aprobá, revisado, rechazar, rechazá, eliminar, borrar, texto, copy, titulo, hashtag, reescribir, corregir, descartar, draft, approve, reject, delete, rewrite, title]
allowed_mcp_resources: [project://state/drafts, project://state/proposals]
requires_hitl: true
allowed_mcp_tools: [draft.approve, draft.reject, draft.delete]
---
# Skill: content-draft

## Preconditions
1. `selected_ids` is not empty.
2. Read the live draft state before proposing (the diff `before` values come from the database, never from memory).

## Rules
1. Act ONLY on the selected drafts; published posts are read-only for this skill.
2. Keep the brand voice; never invent prices, dates or claims that are not in the draft or in `constraints`.
3. Every change is a proposal; the operator approves the exact before/after text.

## Output
JSON only: `{"action": "draft.approve" | "draft.reject" | "draft.delete", "args": {"ids": [..]}}`.

## Approval rule (same as the review page)
An admin approval sets status=approved and approved_by; a non-admin on a pending draft only marks it as editor-reviewed (approved_by). Approval notifies the draft.approved automations and stores the approved text in the brand memory.

## Validation
- A complete audit event chain exists (selection -> skill -> proposal -> approval -> applied) in `cowork_trace` / `audit_trace.jsonl`.
- Text after the change is non-empty and at most the channel limit given in `constraints.max_chars` when present.
```

### B.3 `skills/social-reply/SKILL.md`

```markdown
---
name: social-reply
description: Draft an answer to the inbound social messages the operator selected; sending always needs human approval.
version: 1.0.0
views: [social_inbox]
triggers: [responder, respuesta, contestar, reply, answer, mensaje, comentario]
allowed_mcp_resources: [project://state/inbox, project://state/activity]
requires_hitl: true
allowed_mcp_tools: [social.reply]
---
# Skill: social-reply

## Preconditions
1. Exactly one inbound message per proposal (a reply is personal): with several selected, propose for the first and tell the operator the rest need their own proposal. Every id is an inbound message of this tenant.
2. Read the inbound message text before drafting; never answer from memory.

## Rules
1. One reply per proposal, to the selected message only; never message anyone who did not write first.
2. Never include personal data, credentials, links not given in `constraints`, or promises of price/discount.
3. Sending to a third party is sensitive: always a proposal, never auto-approved.

## Output
JSON only: `{"action": "social.reply", "args": {"message_id": "..", "text": ".."}}`.

## Validation
- A complete audit event chain exists (selection -> skill -> proposal -> approval -> applied) in `cowork_trace` / `audit_trace.jsonl`.
- Text 1..1000 chars, same language as the inbound message.
```


[stderr]
kimi version 2.8.0
The user wants a full technical report in Spanish, Markdown, 15-20 pages (~6500-8000 words), using only the facts provided in SOURCES. I need to output only the Markdown report. Let me carefully compose it following the exact heading structure.

Key facts to quote exactly:
- Test suite: 4278 pass / 0 fail
- Browser e2e 7/7
- Ratchet census: blind=0 migrated=6 gated=166 human_decision=13 mediated=433 machine_public=14 exempt=10
- TypeScript 0 errors
- Security gate 0 high findings
- External examiner rounds: r2 T1 10/T2 21/T3 17/T4 19; r3 21/22/19/18 (T1 fail); r4 26/23/14/19 (T3 fail); r5 28/23/24/19 = 94/100 all PASS
- Project name, integrante, dominio, capa física no aplica, video no aplica
- Ficha Técnica with exactly 11 fields

Structure with exact H1/H2 headings as specified. Let me write ~6500-8000 words in Spanish (Argentina, formal). No credentials, IPs, or emails.

Let me draft the report carefully, section by section. I should aim for roughly 7000 words. Since output is only Markdown report, no preamble.

Let me plan word counts per section:
1. Ficha Técnica — table, ~300 words
2. Resumen ejecutivo — ~400
3. Punto de partida — ~500
4. Diseño lógico — ~600 + ASCII diagram
5. Contrato bidireccional — ~600 + JSON examples
6. Skills progresivas — ~700 + frontmatter excerpts
7. MCP — ~500
8. HITL y Diff exacto — ~700
9. Kill-switch — ~600
10. Trazabilidad — ~600 + JSONL excerpt
11. Motor multi-proveedor — ~500
12. Método de trabajo — ~700
13. Filtro Gandalf — ~800 (4 subsections)
14. Seguridad — ~400
15. Limitaciones — ~400
16. Cómo reproducir — ~300 + commands
Anexo A — AGENT_BOOTSTRAP abridged — ~400
Anexo B — SKILL.md completos — ~600 (the three skill files verbatim-ish)

Total ~7500. Good.

Facts I can use from sources — be careful not to invent:
- Stack: Bun (bun install, bun run), TypeScript (0 errors), zod for schemas, RFC 6902 JSON Patch, SQLite? The sources mention `src/db.ts`, migrations, `db.exec` — database not explicitly named as SQLite. I should say "base de datos" without naming SQLite. Actually `db.exec` suggests bun:sqlite but not stated — don't invent. Say "la capa de datos (`src/db.ts`)".
- Hono? Not stated. Don't name the framework. Routes `/admin/*`. Just say "la aplicación web".
- MCP server: `src/mcp/server.ts`, `src/mcp/streamable-http.ts`, resources project://state/campaigns, drafts, inbox, proposals, activity. Tools with zod schemas (TypeScript equivalent of Pydantic). `cowork.propose` tool. Owner-only tenant.* tools = Odoo provisioning channel, idempotent, audited in mcp_action_audit, disabled unless listed in MCP_ALLOWED_TOOLS.
- Kill-switch: src/agent-killswitch.ts, data-layer guard in src/db.ts, flags fail closed, AGENT_ENABLED alias MCP_ENABLED, COWORK_STRICT=0 emergency, COWORK_ALLOW_STANDING_APPROVAL=1 off by default, COWORK_HITL_ROUTES.
- Skills: campaign-adjust v1.0.0, content-draft v1.1.0, social-reply v1.0.0.
- Contracts: cowork-intent.v1, cowork-confirm.v1, cowork-proposal.v1, cowork-jsonpatch-op.v1, cowork-trace-event.v1.
- Trace stages: selection, skill, proposal, approval, rejection, applied, conflict, denied, failed, expired, legacy, llm_call, policy. hash_v 2 covering timestamp. append-only triggers.
- Evidence values: proposal HITL-5752503A857E, trace_id a8009214351c44c08b81404572b4ef9f, diff_sha256 2c21fd..., chain verification {"ok":true,"rows":12}.
- Multi-provider: LLM_FALLBACK_CHAIN=ollama,groq,openrouter,huggingface; Ollama connection refused, Groq 429, OpenRouter answered; provider openrouter-cloud, fallback_count 2. Providers: Ollama, Groq, OpenRouter, Hugging Face, OpenAI-compatible. Small/fast model per role via COWORK_ROUTER_CONFIG_ID / COWORK_PLANNER_CONFIG_ID; features cowork_router, cowork_planner.
- Ratchet: scripts/cowork-ratchet.ts, blind 0. Census numbers given in prompt: blind=0 migrated=6 gated=166 human_decision=13 mediated=433 machine_public=14 exempt=10.
- Legacy gate: src/cowork/legacy-gate.ts, legacy-trace.ts; sensitive routes list; every HTTP DELETE/PUT/PATCH; JSON bodies kept and replayed; compare-before-write hashes full row including hidden columns; single-use token; original handler runs once.
- Human approvals queue: /admin/cowork; MCP social_reply auto_approve only with COWORK_ALLOW_STANDING_APPROVAL=1.
- parity.test.ts, tenant-scope tests.
- UI: src/views.ts coworkBar(), public/js/cowork.js.
- Commands: bun install, bun run test:entrega2, evidence:entrega2, trace:export, llm:chain, test:cowork-ratchet, contracts:check, test:tenant-scope, bun test src/cowork ...
- External examiner: "kimi swarm on a fresh clone, rubric Filtro Gandalf" rounds r2..r5 with scores. Each failing round produced fixes with tests.
- AGENT_BOOTSTRAP.md at repo root, symlinked as panel/AGENT_BOOTSTRAP.md.
- Rules for agents (6 rules).
- No device layer — not applicable.
- Video: no aplica.
- Método de trabajo: AGENT_BOOTSTRAP.md, multi-AI review loop, writer != reviewer, external examiner rounds.

Limitaciones conocidas (be honest, list documented open items): The sources don't have an explicit "limitations" section, but I can derive documented open items from the sources without inventing: 
- content-draft: "Approve, reject, delete (and later edit)" — edit is future work ("and later edit").
- social-reply: one reply per proposal — bulk replies need individual proposals.
- Router tie-break by small model is only exercised by tests today (disjoint views) — deterministic today.
- COWORK_STRICT=0 restores legacy direct routes (emergency only) — a known escape hatch.
- planner small model: deterministic default if no model answers.
- The generic legacy gate: human_decision=13 buttons are mediated but the approval is the review flow itself... Not exactly limitation.
- Tests stub outbound provider calls (no network in tests) — fallback measured with stubs.
- Standing approval off by default.
- Capa física no aplica; video no aplica.
- kill-switch: system tables stay writable (by design).
- legacy gate: "before ANY handler runs" — the mediation middleware covers /admin/* and /advocacy/*; machine_public=14 routes are public machine endpoints presumably out of scope.

I should frame limitations honestly: these are documented in the sources. I must not invent new ones like "no mobile app". Stick to what's documented: content-draft edit pending ("and later edit"), social-reply one-per-proposal, tie-break only test-exercised, emergency COWORK_STRICT=0, fallback tested with stubbed network, standing approval requires explicit env, edit of drafts listed as future, traces per-tenant, etc. Also "trabajo futuro": editing drafts (explicitly "and later edit"), extending deterministic routing, etc. Keep careful.

Scores: r2 T1 10/T2 21/T3 17/T4 19 → total 67? 10+21+17+19=67. r3: 21+22+19+18=80 (T1 fail? T1 21... wait r3 "21/22/19/18 (T1 fail)" — hmm, T1 scored 21 but marked fail? The prompt says r3 21/22/19/18 (T1 fail). Maybe T1 was eliminatory fail despite points. I'll quote exactly as given without computing totals except r5 = 94/100. Actually r2 total: 10+21+17+19 = 67/100. r4: 26+23+14+19=82/100. I can state sums as arithmetic but safer to just quote per-test scores and the stated 94/100 for r5. I'll quote per-test and only give the 94/100 total as stated. I could mention r2 sums to 67 — that's arithmetic on given numbers; the instruction says quote numbers exactly when given; computing a sum is low risk but might be seen as inventing. I'll avoid sums except the stated one.

Ficha técnica 11 fields exactly:
1. Nombre del Proyecto: Reteia — panel de marketing y comunicación multi-tenant con IA
2. Integrantes y Roles Agénticos: Rafael Lore Truninger — único integrante, cubre todos los roles agénticos (Diseño Lógico, Puente UI, Skills, MCP/Datos, Motor IA, HITL)
3. Área / Dominio y Organización Destinataria: marketing digital y comunicación (campañas de email, contenidos, redes sociales) para PyMEs/organizaciones clientes (multi-tenant)
4. Alcance 
