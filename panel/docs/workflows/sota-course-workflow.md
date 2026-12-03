# Workflow · Reteia 100% SOTA (curso UTN como checklist validador)

> Swarm-first (ley del owner). Lead: Kimi. Objetivo: llevar Reteia al estado del arte
> 2026 en cada capa; el programa del curso UTN valida cada pieza y el trabajo final
> la presenta. Backlog: `docs/project/BACKLOG.md` (entrada 2026-11-11, ampliada).

## Capas SOTA y estado

| # | Pieza SOTA | Fuente | Estado |
|---|---|---|---|
| 1 | Carrusel 429 + cooldowns por proveedor con auto-recuperación | Clase 5 | 🚧 fase 1 (agent-650) |
| 2 | Salida estructurada garantizada (schema estricto por provider) | Clase 4/5 | 🚧 fase 1 (agent-650) |
| 3 | RAG híbrido BM25+vectorial con RRF + re-ranking con LLM | Clase 2 | 🚧 fase 1 (agent-651) |
| 4 | GraphRAG: entidades/relaciones + Local Search BFS multi-salto | Clase 3 | ⏳ fase 2 |
| 5 | Evals: golden set + LLM-as-judge + pass^k (+ regresión en CI) | Clase 8 | ⏳ fase 2 |
| 6 | ToT con poda y backtracking en la planificación del supervisor | Clase 4 | ⏳ fase 3 |
| 7 | CAG: contexto estable de marca precargado (caché de prefijo; keep_alive en Ollama; vLLM/SGLang en GPU) | Clase 3 | ⏳ fase 3 |
| 8 | Reflexion: búfer episódico de lecciones entre corridas | Clase 4 | ⏳ fase 3 |
| 9 | Observabilidad: trazas OTel gen_ai (chat/execute_tool/invoke_agent), costo y calidad por tenant | Clase 8 | ⏳ fase 4 |
| 10 | Skills con anatomía formal (frontmatter + progressive disclosure) | Clase 5 | ⏳ fase 4 |
| 11 | MCP endurecido: StreamableHTTP, OAuth 2.1, registry | SOTA 2026 | ⏳ fase 4 |
| 12 | Ajuste fino por tenant desde aprobaciones (QLoRA→GGUF→Ollama adapter) | Clase 7 | ⏳ fase 5 |
| 13 | Seguridad AgentDojo: allowlist de tools por intención + redteam continuo | Clase 8 | ⏳ fase 4 (endurecimiento) |

✅ = hecho · 🚧 = en curso · ⏳ = pendiente

## Contratos anti-colisión (permanentes)
- `src/embeddings.ts`: contrato de espacio vectorial (fingerprint) intacto.
- Cadena de fallback de providers: firma congelada; el carrusel solo agrega cooldown.
- RAG con flag `rag_hybrid` OFF = path actual byte a byte.
- Nuevas tablas: bloque final en `src/db.ts`, un bloque por agente con su comentario.
- Prohibido: `mock.module('./db')`, git destructivo, test-state.test.ts, scripts/test-sectors.ts (los toca solo el lead en integración).
- Todo OFF-by-default con UI de activación (ley del repo: todo configurable por UI).

## Gates por fase
tsc 0 errores + tests nuevos y relacionados en verde + reviewer adversarial (solo lectura) + smoke tras restart.

## Fase 2 (secuencial por db.ts, en este orden)
1. graphrag → `src/graphrag*.ts`, vistas/rutas propias, tablas `graphrag_*`.
2. evals → `src/evals*.ts`, vistas/rutas propias, tablas `evals_*`.

## Fase 3
tot-planner (src/tot-planner.ts) · CAG (config de proveedor + keep_alive + docs de serving) · reflexion (ampliar approval_memory a lecciones verbales).

## Fase 4
observabilidad (otel.ts + span helpers en llm/tools/orchestrator) · skills formales (migrar SKILL-reteia-*.md a frontmatter estándar + cargador) · MCP StreamableHTTP/OAuth · endurecimiento allowlist por intención.

## Fase 5
pipeline LoRA/QLoRA por tenant (Unsloth → GGUF → Ollama adapter) con dataset desde aprobaciones; UI de entrenamiento por tenant.

## Integración final (lead)
test-state counts · suite completa · docs 1:1 · BACKLOG/MEMORY/CHANGELOG · restart + smoke.

## Contratos fase 2 (definidos antes de despachar)

### GraphRAG (agente fase 2.1)
- Tablas (bloque final en db.ts, comentario `/* graphrag migration */`): `graphrag_nodes(id, tenant_id, kind, name, attrs_json, created_at)`, `graphrag_edges(id, tenant_id, src_node, dst_node, relation, weight, provenance_json, created_at)`, índices por tenant+name y tenant+src/dst.
- API (`src/graphrag.ts`): `extractTriples(text, {llm})` → triples validados por schema (usa chatWithSchema del agent-650 si está disponible; si no, prompt+parse defensivo); `upsertTriple(t, tenantId)` con entity resolution por nombre normalizado (lowercase, sin acentos) — sin embeddings por ahora; `localSearch(query, {maxHops=2, topK})` → seed por búsqueda vectorial/keyword sobre nodos, expansión BFS por aristas, devuelve subgrafo + chunks fuente.
- Rutas/vistas: `src/graphrag-routes.ts` (`/admin/knowledge/graph`: vista grafo lista + extraer + buscar), registro en index.ts en el anchor de rutas de knowledge; item de menú "Grafo de conocimiento" bajo Configurar → Inteligencia artificial (subgrupo ia-group), id `knowledge-graph`.
- Feature flag `graphrag` OFF default; tenant_id obligatorio en toda query (aislamiento).
- Tests: extracción valida (triple roto descartado), entity resolution une variantes, BFS no cruza tenants, flag OFF no expone rutas.

### Evals (agente fase 2.2)
- Tablas (bloque final, comentario `/* evals migration */`): `evals_cases(id, tenant_id, channel, brief, expectations_json, created_at)`, `evals_runs(id, case_id, tenant_id, model, score, verdict, judge_json, created_at)`.
- API (`src/evals.ts`): `runGoldenSet({cases, k=5})` → ejecuta generación por canal k veces, juez LLM con rúbrica 0-1 + pass/fail (chatWithSchema), reporta pass^k y faithfulness; `compareRuns()`.
- Rutas/vistas: `src/evals-routes.ts` (`/admin/evals`), menú bajo Revisar y publicar (id `evals`), feature flag `evals` OFF default.
- Tests: juez con LLM mockeado (veredicto estable), pass^k calcula peor corrida, aislamiento por tenant.

## Contratos fase 3 (definidos antes de despachar)

### ToT con poda (agente fase 3.1) — src/tot-planner.ts
- `planAlternatives(goal, context, {branching=3, maxDepth=2})`: pide al LLM k alternativas de plan por nivel (chatWithSchema con schema de planes), evalúa cada rama con heurística determinista (costo estimado de tokens, nº de pasos, riesgo por tipo de herramienta) + score del LLM opcional; poda las bajo umbral τ (default 0.6, configurable); profundiza solo en la mejor rama; devuelve plan ganador + traza de podas (para explicabilidad, mostrada en el AG-UI monitor).
- Integración: solo en la planificación del supervisor (goals.ts planner) cuando el flag `tot_planner` está ON; OFF = planificador actual intacto. Registro en features/modules/help (convención).
- Tests: poda con umbral, traza completa, OFF = path actual, esquema roto → fallback a planificador actual.

### CAG / contexto estable (agente fase 3.2)
- Config de proveedor: `stable_prefix` (texto largo estable: instrucciones de rol + conocimiento de marca) almacenado en llm_configs (columna nueva, migración defensiva) y enviado como prefijo del system prompt en cada llamada; en Ollama además `keep_alive` configurables (default -1 solo si hay suficiente RAM — documentar riesgo) y opción de `cache_prompt` en llamadas.
- UI: campo en opciones avanzadas del proveedor + doc en LLM_SETUP.md.
- Tests: prefijo estable se antepone y no se duplica; keep_alive llega al request de Ollama (fetch mockeado).

### Reflexion (agente fase 3.3)
- Ampliar la memoria episódica de aprobaciones existente (approval_memory) a "lecciones verbales": después de un ciclo critic REVISE/FAIL resuelto, el crítico genera una lección breve ("no usar X tono para canal Y") que se guarda y se inyecta en el próximo ciclo del mismo tenant.
- Flag `reflexion` OFF default; tests: lección persiste y se inyecta; OFF = nada cambia.

## Contratos fase 4 (definidos antes de despachar)

### Observabilidad OTel (agente fase 4.1) — src/otel.ts
- Span helpers mínimos sin dependencia externa dura: `startSpan(name, attrs)`/`endSpan(span)` con anidamiento por AsyncLocalStorage o stack simple; atributos gen_ai de facto: `gen_ai.operation.name` (chat/execute_tool/invoke_agent), `gen_ai.request.model`, `gen_ai.usage.input_tokens/output_tokens`, `tenant_id`.
- Instrumentación: envoltorio en generateWithConfig (llm.ts — un hunk puntual), en la invocación de tools del orquestador, y en los runs del orquestador v2.
- Export: JSON Lines a `logs/otel-traces.jsonl` (append, rotación simple por tamaño >20MB → rename .1) + UI: sección "Trazas" dentro de la pantalla de estadísticas o nueva `/admin/observability` (flag `observabilidad` OFF default): tabla de spans recientes, costo por tenant, latencia p50/p95.
- Tests: spans anidados correctos; atributos presentes; JSONL escribe y rota; flag OFF = zero overhead (helpers no-op).

### Skills formales (agente fase 4.2)
- Cargador src/skills-loader.ts: parsea SKILL-reteia-*.md y skills de contenido; extrae frontmatter (name/description/version) y directivas; progressive disclosure: el sistema solo inyecta name+description en el contexto del agente y carga el cuerpo completo bajo demanda cuando el agente declara la skill activa.
- Migración mecánica de los SKILL-reteia-*.md existentes a frontmatter estándar (name/description/version obligatorios) SIN cambiar contenido.
- Tests: parse de frontmatter, disclosure progresivo (cuerpo no presente hasta activación), skills viejas sin frontmatter siguen funcionando (fallback a nombre por archivo).

### MCP 2026 (agente fase 4.3)
- Auditoría + hardening del MCP server existente (src/mcp/): actualizar a spec reciente (StreamableHTTP como transporte adicional, mantener HTTP actual por compat), verificar fix de CVE conocidos del SDK (>=1.24.0), protección DNS rebinding ya presente verificada, OAuth 2.1 documentado como roadmap si no aplica local.
- Tests: transporte nuevo arranca y responde initialize/tools/list; compat vieja intacta.

### Allowlist por intención (agente fase 4.4) — src/tool-intent-guard.ts
- Guarda determinista: cada corrida del orquestador declara intención (publicar / generar / analizar / moderar); la guarda expone SOLO las herramientas de esa intención (mapa cerrado intención→tools, configurable por admin con defaults seguros).
- Integración en orchestrator-v2 tool dispatch: tool fuera de la allowlist de la intención → denegado + audit (fail-closed). Flag `tool_intent_guard` OFF default.
- Tests: herramienta fuera de intención denegada; admin puede ampliar el mapa; OFF = dispatch actual.

### LoRA por tenant (agente fase 5) — src/lora-pipeline.ts
- `exportApprovalDataset(tenantId, {minPairs=20})`: arma JSONL de preferencia desde aprobaciones/rechazos humanos de drafts del tenant (brief+contexto → pieza aceptada = chosen; rechazada = rejected si hay par).
- `trainAdapterScript(datasetPath, {baseModel='qwen3:4b'})`: genera script Python Unsloth (QLoRA) listo para correr en GPU (Colab/local) — el panel NO entrena en servidor; exporta dataset + script + instrucciones.
- `importAdapter(tenantId, adapterPath)`: registra en config del tenant el adapter para Ollama (Modelfile ADAPTER), con validación de archivo.
- Rutas: /admin/settings/llm-adapters (dataset export, descarga del script, estado por tenant). Flag `lora_adapters` OFF default.
- Tests: dataset export solo del tenant, par elegido/rechazado correcto, script generado con modelo y paths, validación de import.
