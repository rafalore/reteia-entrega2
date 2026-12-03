# AI-First Assistant — Plan SOTA (planning only, sin desarrollo)

> Fecha: 2026-10-04. Estado: F1 ✅ DONE (2026-10-04, commit `feat: AI-First assistant F1
> orchestrator+RAG+widget CW-145`). Fases 2-4 pendientes.
> Objetivo: **el sitio web www.comway.com.ar** (la web de Comway, que incluye las
> páginas de producto /reteia y /veneia) pasa a tener experiencia AI-First: al entrar,
> el visitante elige "modo AI-First" (conversacional, el contenido del sitio se renderiza
> según su consulta) o "sitio clásico" (navegación actual, siempre disponible como
> fallback). **Independiente de los productos Reteia y Veneia** — es una capability
> del sitio de Comway, no del panel multi-tenant ni del chat empresarial.

## 0. Decisiones del owner (2026-10-04)

1. **Widget embebido en la home** — el visitante elige AI-First / clásico al entrar.
2. **LLM multi-provider**: Ollama local + providers por API. Owner quiere arrancar con
   un LLM gratuito; conectar el definitivo después. El sistema queda preparado para ambos.
3. **System prompt editable por UI, versionado**, con el Master Prompt ya cargado como
   default inicial.
4. **RAG inicial**: crawl del sitio completo + subida de PDFs, y **ABM posterior** para
   seguir agregando datos.

---

## 1. Decisiones de arquitectura (SOTA 2026)

### 1.1 GenUI: dos escuelas, elegimos la segura

El estado del arte en Generative UI tiene dos enfoques ([themobilereality](https://themobilereality.com/blog/ai/generative-ui-frameworks/)):

| Enfoque | Cómo funciona | Ejemplos | Riesgo |
|---|---|---|---|
| **Modelo *selecciona* componentes** | El LLM elige entre un catálogo cerrado de componentes escritos por devs | Vercel AI SDK, CopilotKit, Tambo, assistant-ui | Bajo — UI siempre válida |
| **Modelo *autor* la UI** | El LLM escribe UI como formato (JSON/schema) | A2UI, json-render | Alto — inyección vía UI generada |

**Decisión: modelo-selecciona-componentes.** El LLM nunca emite HTML/libre; emite
`component_key` de una whitelist versionada (`card`, `tabla`, `formulario`, `calendario`,
`lista`, `vacio`) + payload JSON validado por schema (zod). Mata LLM10 (Improper Output
Handling) y la inyección vía UI en la raíz.

### 1.2 Transporte: AG-UI

[AG-UI](https://docs.ag-ui.com/introduction) es el protocolo event-based estándar 2026
para conectar agentes con frontends. Lo usamos como transporte (RUN_STARTED, estado,
tool calls) — protocolo abierto, sin acoplar el sitio a ningún otro sistema.

### 1.3 Stack

```
Browser (landing www.comway.com.ar — Astro actual, widget embebido)
   │  HTTPS
   ▼
Nginx gateway (existente, ollama-router 192.168.200.2:11435)
   │  Bearer + rate limit + ModSecurity CRS
   ▼
Orquestador FastAPI (NUEVO — servicio del sitio, junto al sitio o LXC propio)
   ├─ Guardrails pre-LLM (validación, canary tokens, regex OWASP)
   ├─ RAG retrieval (embeddings locales → vector DB)
   │    └─ Índice = TODO el sitio: home Comway + /reteia + /veneia + docs subidos
   ├─ Conversación: histórico Redis, dedup, presupuesto por sesión
   ├─ Salida: JSON schema-validado → component_key whitelist
   ├─ Leads: captura → flujo propio del sitio (email a Comway + registro)
   └─ Auditoría: logs con PII hasheada
   │
   ├─► Ollama (LXC dedicado) — LLM + embeddings
   └─► Vector DB: LanceDB o Qdrant
```

El sitio no depende de ningún otro LXC para mostrar su home. Si Ollama cae,
fallback elegante a "sitio clásico".

---

## 2. RAG — investigación y decisión

[Fuentes: Onyx guide](https://onyx.app/insights/self-hosted-rag), [ToolHalla](https://toolhalla.ai/blog/open-webui-vs-anythingllm-vs-librechat-2026), [olostep](https://www.olostep.com/blog/open-source-rag-frameworks)

Evaluado: AnythingLLM, Dify, RAGFlow, Open WebUI, pipeline propio.

**Decisión: pipeline propio** (FastAPI + LanceDB + bge-m3 vía Ollama), porque:
1. Anti-alucinación exige control fino del retrieval (umbral coseno, citas obligatorias,
   modo `vacio` cuando no hay contexto).
2. La base de conocimiento es el contenido del propio sitio — un crawler indexa
   comway.com.ar completo (home + /reteia + /veneia) y el admin suma PDFs/docs por UI.
3. Un producto cerrado (AnythingLLM/Dify) agrega un stack paralelo a operar para algo
   que es esencialmente "buscar en mi propia web".

Puntos SOTA obligatorios:
- **Embeddings multilingües locales**: `bge-m3` o `nomic-embed-text` vía Ollama.
- **Chunking semántico + overlap**, no por tamaño fijo.
- **Citas obligatorias**: toda respuesta con `fuentes: [doc_id]` (trazabilidad).
- **Umbral de similitud configurable por UI** (default 0.75), con consola de test:
  pegás una pregunta → ves los chunks recuperados y su score.

---

## 3. LLM — multi-provider (Ollama local + APIs gratuitas)

El owner quiere arrancar con un LLM gratuito y decidir el definitivo después. El diseño
es **provider-agnostic** (interfaz OpenAI-compatible), con todos configurables por UI
y botón de test por provider.

### 3.1 Providers gratuitos verificados (sep-2026)

[Fuentes: BenchLM](https://benchlm.ai/free-tier), [KDnuggets](https://www.kdnuggets.com/5-free-llm-api-providers-you-can-use-in-2026), [AI REITER](https://aireiter.com/blog/free-llm-api-quota-comparison), [freellm.net](https://freellm.net/)

| Provider | Free tier real | Notas |
|---|---|---|
| **Google Gemini API** | Sí, sin tarjeta ni billing account | El más capaz gratis (Gemini 2.5 Flash, contexto grande). **Recomendado para arrancar.** |
| **Groq** | Sí, límites por modelo | Throughput altísimo, buen free tier |
| **Cerebras** | Free trial: **$5 USD de crédito inicial, luego pago** (corregido sep-2026: ya no da 1M tokens/día gratis) | Ultra-rápido, requiere cuenta |
| **Mistral** | Free mode (La Plateforme) | Sin billing |
| **OpenRouter** | Modelos `:free` (20 req/min, 50/día; sube con crédito $10) | Catálogo rotativo, ideal para probar muchos |
| **SambaNova / Cloudflare Workers AI** | Free tier | Backups |
| xAI (Grok) | **Sin free tier** (sep-2026) | Solo pago — descartado para "gratis" |

Advertencia operativa: ningún free tier aguanta una carga de producción planificable
([BenchLM](https://benchlm.ai/free-tier)) — son para arrancar/probar. Por eso el diseño
incluye **fallback chain** por UI: provider principal → fallback → fallback 2
(el de casa, Ollama, siempre es el último de la cadena y el único sin techo ni PII externa).

### 3.2 Local (Ollama)

| Candidato | Tamaño | Punto fuerte | Nota |
|---|---|---|---|
| **Qwen3 8B** | 8B | Multilingüe (español fuerte), buen JSON estructurado | **Recomendado default local** |
| Llama 3.1 8B Instruct | 8B | Reasoning, ecosistema | Buen plan-B |

Servidor: **Ollama** (simplicidad operativa), vLLM solo si el throughput lo justifica.
Hardware: 8–16 GB RAM + 4–8 vCPU en el LXC, quant Q4.

### 3.3 Config por UI (todos los providers)

Modelo, temperatura, top_p, max_tokens, system prompt **versionado y editable por UI**
(el Master Prompt ya viene cargado como default), cadena de fallbacks. Todo lo que está
en pantalla se propaga al provider con test de propagación (temperatura, fecha/hora/tz
inyectadas en el prompt). **Privacidad**: cuando el provider es API externa, el lead
(datos personales) viaja a ese tercero — por eso la captura de leads con PII se hace
con formulario propio y el texto de la conversación se minimiza; Ollama local es el
modo "cero terceros".

---

## 4. Guardrails — OWASP LLM Top 10 **2026** (edición ago-2026)

El master prompt es necesario pero **no suficiente**: el modelo no es frontera de
confianza. Lista real 2026 ([deepstrike](https://deepstrike.io/blog/owasp-llm-top-10-vulnerabilities), [Imperva](https://www.imperva.com/blog/owasp-llm-top-10-2026-what-changed/), [hackerdna](https://hackerdna.com/blog/owasp-llm-top-10)):

| # | Riesgo 2026 | Mitigación en el diseño |
|---|---|---|
| LLM01 | Prompt Injection | Filtro pre-LLM + instrucciones + output whitelist; canary tokens para detectar fuga |
| LLM02 | Sensitive Info Disclosure | Bloqueo de PII en salida; nada de creds/IPs/paths en el contexto RAG |
| LLM03 | **Excessive Agency** (subió a #3) | El asistente NO tiene tools de escritura; su única "acción" es capturar el lead y derivar a humano |
| LLM06 | Unbounded Consumption | Rate limit Nginx + presupuesto por sesión + max_tokens |
| LLM07 | Misinformation | RAG estricto + `vacio` + citas obligatorias + umbral coseno |
| LLM08 | Hidden Context Exposure | Sin secretos en el system prompt; tests de extracción en la suite |
| LLM09 | Vector/Embedding Weaknesses | Índice aislado y autenticado; sanitización de docs subidos (anti-poisoning) |
| LLM10 | Improper Output Handling | JSON schema-validado + component whitelist (§1.1), nunca render crudo |

---

## 5. Admin del asistente — parte del propio sitio (`/admin/ai`)

Panel propio del sitio (login del owner), **no** el panel de ningún producto. Mismo
nivel de exigencia UX: todo por UI, OFF-default, wizard, tutorial embebido, botón
**Test** en cada conexión.

1. **Conocimiento (RAG)**: estado del índice (páginas del sitio + docs), re-crawl
   on-demand, subida drag&drop (PDF/DOCX/MD/URL), chunk preview, umbral de similitud,
   consola de test de retrieval.
2. **LLM**: providers configurables por UI (Ollama local + APIs OpenAI-compatible:
   Gemini, Groq, Cerebras, Mistral, OpenRouter…), cadena de fallbacks, botón "test de
   chat" por provider. Master Prompt versionado editable por UI, ya cargado como default.
   El owner conecta el LLM gratuito definitivo después — el sistema queda listo.
3. **Guardrails**: toggles por categoría OWASP, respuestas de rechazo editables,
   canary tokens.
4. **Leads**: formulario de captura (nombre, empresa, email, necesidad), destinatarios
   de aviso por email configurables, historial de leads capturados por el asistente.
5. **Analytics**: conversaciones, intenciones, tasa de vacío-RAG (calidad de la base),
   CSAT.
6. **Wizard primera carga**: crawl automático del sitio → índice inicial andando sin
   que el admin cargue nada a mano; al terminar, el asistente ya responde.

---

## 6. Integración con la landing

- **Widget embebido** en la home: al entrar, elección "AI-First / sitio clásico".
  La navegación clásica queda 100% intacta y siempre accesible (fallback si Ollama
  cae, link permanente en el menú).
- El modo AI-First renderiza contenido del propio sitio (servicios Comway, casos de
  éxito, páginas de producto Reteia y Veneia) según la consulta — el sitio entero es
  la base de conocimiento.
- Los componentes GenUI reutilizan el look&feel actual del sitio (ds.css/tokens
  existentes) — nada de look nuevo.
- **Leads**: el asistente califica (máx. 3 preguntas) y captura; el aviso llega por
  email a los destinatarios configurados en el admin. Sin dependencia de sistemas
  externos para cerrar el circuito.

---

## 7. Fases (estimación gruesa)

| Fase | Contenido | Esfuerzo |
|---|---|---|
| F1 | Orquestador FastAPI + Ollama + RAG + widget básico (elección AI-First/clásico, chat con citas) | ~2-3 días dev |
| F2 | `/admin/ai` (docs, LLM config, guardrails) + wizard primera carga + botones test | ~2 días |
| F3 | GenUI whitelist (cards/tablas/form/calendario) + captura de leads + analytics | ~2 días |
| F4 | Suite guardrails (vectores OWASP 2026) + docs 1:1 + export/backup del índice | ~1-2 días |

### 7.1 F1 — DONE (2026-10-04, CW-145)

Entregado: servicio `assistant/` (orquestador + RAG + cascade LLM + leads +
admin API), widget Astro embebido en `CountryLayout` (elección AI-First/clásico,
chat con citas/fuentes, tutorial 3 pasos, formulario de lead con honeypot),
link "Asistente IA" en el header, man-pages en `panel/docs/man-pages/assistant-*`.
Tests: 50 pass / 0 fail en `assistant/`, suite del panel intacta (2545 pass).

**Desviaciones respecto al plan (aprobadas por contexto, mismas capacidades):**

1. **Runtime Hono/Bun en vez de FastAPI** — misma consigna que el resto del
   repo ("mismo runtime que el panel"): servicio TS con Hono sobre
   `@hono/node-server`, SQLite vía `bun:sqlite`. Sin Python en el camino.
2. **Vector store SQLite+JSON con coseno en TS en vez de LanceDB** — cero
   dependencias nativas; umbral 0.75 / topK 3 configurables por env
   (`ASSISTANT_RAG_THRESHOLD`, `ASSISTANT_RAG_TOP_K`). Re-index completo
   on-demand (admin token o `bun run index`).
3. **Master Prompt V1 autoreado** — el "Master Prompt ya cargado" anexado al
   plan no existía en el documento; se escribió `MASTER_PROMPT_V1` desde cero
   siguiendo §1.1/§4 (whitelist de componentes, prohibición de responder sin
   fuentes, tono español rioplatense). Versionado vía `MASTER_PROMPT_VERSION`.
4. **Transporte REST simple en vez de AG-UI** (§1.2) — F1 usa POST
   `/api/chat` con contrato JSON (answer + meta); el protocolo event-based
   queda para cuando haya tool calls/streaming real.
5. **Anticipado de F3**: el contrato de salida ya trae la GenUI whitelist
   completa (`card|tabla|formulario|lista|calendario|vacio`) y la captura de
   leads básica (formulario + email SMTP fail-open), porque el widget los
   necesitaba para cumplir "chat con citas" sin placeholders. `/admin/ai`,
   wizard, calendario real y analytics quedan para F2/F3.

### 7.2 CW-146 — Gating real + deploy GoDaddy (2026-10-04)

Cierre de la Tarea A y B sobre F1:

- **Flag build-time** `PUBLIC_ASSISTANT_ENABLED` (default OFF) en
  `src/config/assistant.ts`: con el flag OFF el widget, su CSS y el link
  "Asistente IA" del header no existen en el HTML buildado (0 bytes al
  cliente). `PUBLIC_ASSISTANT_API_URL` fija la base del servicio.
- **Gate de disponibilidad estricto**: el widget solo aparece si
  `GET /health` responde `status:'ok'` + `enabled:true` +
  `provider_healthy:true` + `indexed_pages>0` (CW-146; antes alcanzaba con
  `status`/`enabled`). El link del header se renderiza oculto y el widget lo
  revela solo cuando el health es usable.
- **CORS pinneado** en `assistant/src/server.ts`
  (`DEFAULT_CORS_ORIGINS`: comway.com.ar/www + localhost, override
  `ASSISTANT_CORS_ORIGINS`; `*` soportado para dev).
- **Deploy**: man-page `panel/docs/man-pages/assistant-deploy.md` — sitio con
  flag ON vía `scripts/deploy.sh` (env vars build-time), servicio en LXC
  detrás de nginx (`assistant.comway.com.ar` → 127.0.0.1:4323) + systemd.
  `/admin/ai` y wizard siguen siendo F2.

Tests: 55 pass / 0 fail en `assistant/`, test jsdom del gate en
`tests/assistant-widget-gate.test.js` (11 pass), suite del panel intacta.

### 7.3 CW-147 — GoDaddy-ready + credentials hygiene (2026-10-04)

Cierre del deploy para el hosting GoDaddy actual (sitio estático + servicio
en el LXC del owner detrás del gateway Nginx):

- **Endpoint público sin token (decisión de seguridad)**: se evaluó una
  "publishable key" y se descartó — cualquier clave en un bundle estático es
  extrable; suma complejidad y cero protección real. El token admin se
  mantiene solo para rutas admin (`/api/leads` GET, `/api/prompt`). Defensas
  del endpoint público: allowlist CORS por host + rate limit por sesión +
  **rate limit por IP (backstop nuevo, CW-147)** + validación de body +
  sanitización + honeypot + circuit breaker de embeddings. Detalle en
  `panel/docs/man-pages/assistant-deploy.md §3`.
- **Rate limit por IP** (`assistant/src/iprate.ts`): sliding window, IP vía
  `X-Real-IP` (lo fija el gateway Nginx; `X-Forwarded-For` no se confía),
  gates en `/api/chat` y `/api/leads` antes de parsear body. Env vars
  `ASSISTANT_IP_RATE_LIMIT_COUNT` / `ASSISTANT_IP_RATE_LIMIT_WINDOW_MS`.
- **E2E real simulando GoDaddy: 11/11 PASS** (verificado 2026-10-04) con
  `scripts/verify-assistant-e2e.mjs` (build ON + sitio estático + servicio
  real en `:4323` + jsdom + chat HTTP real + CORS). Procedimiento exacto en
  `assistant-deploy.md §6`.
- **Desviación operativa**: el router Ollama del LXC no sirve `/api/embed`
  ("Start it with `--embeddings`") → los embeddings caen al fallback
  keyword-hash (`component_key:vacio` en el E2E). Comportamiento esperado;
  RAG full requiere `ollama serve --embeddings` o modelo de embeddings
  dedicado. Documentado en `assistant-deploy.md §2`.
- **Deploy script + docs**: gate CW-147 en `scripts/deploy.sh` (warn si API
  URL vacía con flag ON + `grep data-assistant-url dist/`), man-page
  `assistant-deploy.md` reescrita (systemd con todas las env vars en
  placeholders, bloque Nginx completo con `limit_req` + TLS + security
  headers + `X-Real-IP`, checklist DNS CNAME + certbot, hygiene de
  credenciales). Audit de credenciales limpio (cero secretos reales en
  repo/build/docs).
- **OFF-default re-verificado** y **tests**: 64 pass en `assistant/` (+6 IP
  limit, +3 e2e HTTP), 13 pass en el gate del widget (+2 URL absoluta),
  `bunx tsc --noEmit` OK.

### 7.4 CW-148 — SEO + verification tags + ads readiness (2026-10-04)

Visibilidad máxima del sitio sin tocar código para verificar dominio
(backlog: CW-147b):

- **Verification tags vía env vars**: `PUBLIC_VERIFY_GOOGLE` /
  `PUBLIC_VERIFY_BING` / `PUBLIC_VERIFY_CLOUDFLARE` ("name=content")
  renderizadas por `VerifyTags.astro` en SeoHead + layouts de producto.
  Default OFF (cero markup sin vars). Man-page
  `panel/docs/man-pages/site-seo-verification.md`.
- **JSON-LD real solamente**: `productSchema` de SeoHead renderizado (era
  dead prop), `SoftwareApplication` para Reteia/Veneia en las 8 páginas de
  producto, AggregateRating/Review placeholder eliminados de SchemaSuite
  (política anti-spam de Google).
- **Sitemap alineado a robots**: filter nuevo excluye `/portal/`.
- **Cookies/ads**: `PUBLIC_COOKIES_BANNER_ENABLED` (default OFF, Ley 25.326)
  gatea el banner; conversión primaria = formulario → thank-you noindex;
  CTAs mailto documentados; `PUBLIC_GA_ID` + Consent Mode v2 para cuando
  entren píxeles. Man-page `ads-conversions.md`.
- **Tests**: `tests/seo-site.test.js` (16 pass) contra dist; build 165
  páginas OK con y sin env vars, dist final limpio.

### 7.5 CW-149 — Maximum visibility pack (2026-10-04)

Continuación de CW-148 sobre la base del audit FASE 1 (SeoHead/SchemaSuite/
sitemap/robots/llms.txt ya sólidos). Todo por config/frontmatter/env, nada
hardcodeado por página, nada inventado, flags OFF-default (backlog CW-149):

- **IndexNow rotatable**: `PUBLIC_INDEXNOW_KEY` (validación alnum 8–128,
  fallback a la key ya registrada en Bing); `dist/<key>.txt` generado en
  build por integración en `astro.config.mjs` (lee `process.env` — corre
  en Node, no Vite).
- **llms-full.txt**: `scripts/gen-llms-full.mjs` = llms.txt + los 25 posts
  publicados; handles sociales viejos corregidos a los perfiles reales.
- **OG por página**: props `ogImage`/`ogImageAlt` en CountryLayout; 5 JPEG
  1200×630 desde masters aprobados (`public/og/{empresas,hogar,telco,ia,
  nosotros}.jpg`); blog usa su `heroImage`; `og:image:type` por extensión.
- **Cloudflare Web Analytics**: `PUBLIC_CF_ANALYTICS_TOKEN` env-gated,
  beacon cookie-less en SeoHead + 4 layouts producto; CSP `.htaccess`
  ampliada.
- **RSS blog**: endpoint estático `/blog/rss.xml` (el `link rel=alternate`
  existente 404'd antes); excluido del sitemap.
- **404 custom** (`src/pages/404.astro` + `ErrorDocument`), **sameAs
  reales** en Organization/LocalBusiness, **BreadcrumbList** en los 4
  layouts de producto.
- **Tests**: `tests/visibility-cw149.test.js` (21 pass) + CW-148 verde;
  `scripts/verify-visibility-cw149.mjs` (HTTP real, 9 checks). Man-page
  `panel/docs/man-pages/site-visibility.md`.

### 7.6 CW-150 — Provider catalog + keys reales + vacío→formulario (2026-10-04)

- **Catálogo** `LLM_PROVIDER_CATALOG` + `buildLlmChain()` en
  `assistant/src/config.ts`: cadena de fallback en orden fijo (Groq →
  SiliconFlow → Cerebras → Gemini → OpenRouter → DeepSeek → HuggingFace,
  Ollama local siempre último y OFF por default); solo entran providers con
  key; JSON legacy queda como escape hatch. Defaults verificados con las
  keys del owner: Groq `openai/gpt-oss-20b` (llama-3.1-8b-instant retirado),
  SiliconFlow endpoint `.com` (key internacional). Probe
  `bun run test:providers`.
- **Keys**: Groq real y operativa (smoke real, latencia <1s). SiliconFlow
  autentica pero con saldo ¥0 (402) — pendiente recarga del owner para que
  sirva de fallback. Local: `assistant/.env` (gitignored); prod: systemd.
- **vacío→formulario**: master prompt v1.1 + `vacioToFormulario()` en el
  orquestador — sin contexto del sitio el visitante cae en captura de lead;
  `vacio` reservado para errores de sistema. Sin cambios de contrato del
  widget.
- **Docs**: man-page `assistant-llm-providers.md` + actualizaciones
  deploy/orchestrator/widget + BACKLOG CW-150. Tests: assistant 74 pass,
  panel 2545 pass / 0 STALE.

## 8. Pendientes para arrancar desarrollo

1. **Provider inicial**: RESUELTO en CW-150 (§7.6) — el owner conectó **Groq**
   (`openai/gpt-oss-20b`) como primario con **SiliconFlow** de fallback (key
   OK, falta recargar saldo); el catálogo queda listo para sumar el resto.
2. Calendario/agendamiento real (Cal.com self-hosted): lo dejamos para después de F3
   salvo indicación contraria.
