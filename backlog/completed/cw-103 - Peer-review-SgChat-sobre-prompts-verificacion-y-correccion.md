---
id: CW-103
title: 'Peer-review SgChat sobre prompts: verificación y corrección de hallazgos (HIGH-1, HIGH-2, BIAS-1, menores)'
status: Done
assignee: []
created_date: '2026-09-17 02:57'
updated_date: '2026-09-17 03:25'
labels:
  - prompts
  - agents
  - quality
milestone: in-progress
dependencies:
  - CW-102
ordinal: 103000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verificación hallazgo por hallazgo del análisis de peer-review que SgChat hizo sobre los prompts de Reteia (`/mnt/mail/shared/prompt-review/sgchat-analysis-reteia-prompts-v1.md`). Resultado: 3 HIGH/BIAS verdaderos corregidos, 4 menores (3 verdaderos corregidos, 2 falsos documentados), 1 deuda registrada. Suite final **1768 pass / 0 fail / 159 archivos** (baseline CW-102: 1763 + 5 tests nuevos); `tsc --noEmit` limpio.

**HIGH-1 — Validador determinista del planner: VERDADERO, corregido.**
El PLANNER_SYSTEM pedía "todo plan que publica termina en nodo publish" pero era free-text sin enforcement (solo validación Zod de shape/deps/ciclos). Fix en `panel/src/agents/goals.ts`:
- `superRefine` de `goalPlanSchema`: nodo `publish`/`approval_gate` con `approval: 'never'` → issue "el gate humano es obligatorio" (tool_mcp NO se tocó: `approval: 'never'` es válido ahí y el test de triggers nivel-2 lo usa).
- `planGoal`: goal con `channels.length > 0` y plan sin nodo `publish` → issue determinista que alimenta el reintento con feedback; si persiste, `ok:false` a edición manual del wizard. Goals sin canales no exigen publish (sin falsos positivos).
- 4 tests nuevos en `goals.test.ts` (schema gate ×2 tipos, sin publish con canales, retry publish-never con feedback, sin canales OK).
- Commit `2b2419d`.

**HIGH-2 — Nodo de degradación Ollama sin system ni prompt: VERDADERO, corregido.**
`defaultOllamaExecutor` (`panel/src/agents/orchestrator-v2.ts`) corría `String(ctx.config.prompt ?? '')` con `system: undefined`. El camino principal (`makeLlmExecutor` en `goal-runner.ts`) nunca usa `config.prompt`, así que el fallback corría prompt vacío. Fix: prioridad a `config.prompt` no vacío; si no, se reconstruye el mínimo (paso + `goal_type` + inputs) replicando `buildLlmPrompt` (no importable por ciclo de imports), y system de piso `OLLAMA_FALLBACK_SYSTEM` con guardrails. Alcanzable solo con opt-in `ollama_fallback_enabled` del rol supervisor. 1 test nuevo (mock.module de `../llm` captura prompt/system). Commit `19dd651`.

**BIAS-1 — Marcas de terceros en masters de imagen: VERDADERO, corregido.**
"NO incluyas logos de terceros (Microsoft, Google, Hikvision, Dahua, etc.)" en 4 planos: seed `image_master` + `image_edit_master` (`scripts/migrate.ts`), fallback `DEFAULT_IMAGE_MASTER_PROMPT` (`src/master-prompts.ts`), fallback `DEFAULT_IMAGE_EDIT_MASTER_PROMPT` (`src/image-generation.ts`). Nombres de marcas en un negative prompt son sugesteros para el modelo de imagen → reemplazo por "NO incluyas logos de terceros ni marcas ajenas." (sin ejemplos). Prod (`panel/database/panel.db`, filas 3 y 4) actualizada con UPDATE acordado; backup previo en `~/backups/predump-prompts-image-masters-cw103-20260917-003027.{sql,txt}`. La "Hikvision" de la fila `Master Prompt Comway` (id 1) es catálogo de servicios factual, NO sesgo — no se tocó. Commit `ceb218d`.

**Menores — VERDADEROS, corregidos (commit `1cd4e4a`):**
- KB factory: el preamble `system_master` de `src/knowledge/prompt-factory.ts` omitía el bloque "Guardrails de seguridad" que sí tienen seed y fallback de `llm.ts` → agregado (mismo texto, paridad entre planos).
- best-time-to-post: `explainBestTime()` pedía "español rioplatense" mientras todo el resto del producto pide neutro → registro neutro.
- socialcore master: "de Reteia para {{company_name}}" hardcodeaba la plataforma → "de {{website_name}} para {{company_name}}" (white-label) en seed + fallback + cadena de render; prod (fila 173) UPDATE con backup previo (`~/backups/predump-socialcore-kit-master-cw103-*.txt`).

**Menores — FALSOS, documentados (sin cambio):**
- Narrator recall sin scope: `src/reports/narrative.ts` no usa memoria/recall en absoluto. El recall de ejemplos vive en `brand-voice.ts` (análisis de voz, acción explícita del usuario) y la instalación es single-empresa (una DB por cliente, ver `docs/reseller/SETUP.md`), así que el "scope por tenant" es N/A por arquitectura.
- `generated_rules` sin review: solo se inyecta a `buildSystemPrompt` cuando el perfil de voz de marca está ACTIVO (acción explícita del usuario) y el perfil es editable en la UI → el review humano ya existe en el loop.
- Role fallback "Ejecutá el rol de ${name}": ya loguea `logger.warn('[agents/roles] Prompt no encontrado: ...')` (`src/agents/roles.ts:33`) exactamente cuando firea el fallback.

**Deuda registrada (sin cambio):**
- Predictor claims (LOW): pasar los claims permitidos del KB como contexto al LLM del predictor (`src/social-intel/predictor.ts`) requeriría cablear la knowledge base al predictor; no trivial → deuda. El predictor ya comunica sus factores (weights) en la justificación.

**Convergencia (docs, commit `609c0ed`):** regla §13 en `panel/docs/project/SKILL-reteia-docs.md` (Immutable rules): vocabulario convergido con SgChat — "filtro de salida determinístico", registro instruction (tuteo rioplatense al LLM) vs registro output (neutro al usuario), niveles de autonomía del contrato CW-93, y los 3 planos de master copies (seed / fallback / KB-draft).

**Salvedades:** `bun test src/best-time-to-post.test.ts` aislado falla por timeout preexistente (5s) en `explainBestTime fallback sin LLM` — falla igual en HEAD sin cambios y pasa en la suite completa; no introducido por CW-103. `panel/docs/chat-feedback.json` sigue sin commitear (ley CW-99) y `panel/src/ads.ts` sigue untracked.
<!-- SECTION:DESCRIPTION:END -->
