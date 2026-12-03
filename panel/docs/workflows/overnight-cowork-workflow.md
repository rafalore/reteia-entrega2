# Overnight Cowork Workflow — 2026-10-21

Objetivo: cerrar el backlog pendiente de desarrollo del panel Reteia sin intervención del usuario.
Orquestador: Kimi (main agent). Agentes: A–E en paralelo (batch 1), F–H en batch 2.

## Leyes canónicas (cada agente las lee ANTES de editar)
- `docs/workflows/COWORK_PROTOCOL.md`
- `docs/project/RULES.md`
- `docs/project/SKILL-reteia-auto-dev.md` (MODULE_GROUPS + PATH_FEATURE_MAP + hasFeatureSync + menú condicional + 403 amigable)
- `docs/project/SKILL-reteia-test.md` (correr SOLO los tests de lo tocado + `bunx tsc --noEmit`)
- `docs/project/SKILL-reteia-docs.md` (docs 1:1 al cerrar)
- `docs/project/SKILL-design-system.md` (UX no-técnico, WCAG AA)

## Reglas transversales
- Proyecto: `/home/claude/comway-FINAL/panel` (TypeScript/Bun).
- CERO georreferenciación de Comway en copy visible (ni "Salta", ni "Argentina y Paraguay").
- NO git commit/push. NO deploy. NO reiniciar el servicio (lo hace el orquestador al final).
- NO matar los previews :4321 (astro) y :8901 (mailing).
- Cada agente escribe summary en `/home/claude/.reteia/cowork/<letra>-summary.md`.
- Cada agente corre `bunx tsc --noEmit` y `bun test <sus archivos>` al terminar. Baseline suite completa: 3166 pass / 0 fail (esperado).

## Dominios de archivos EXCLUYENTES (anti-colisión)

### Agente A — Menú Config estilo Panel de Control
- **Suyo exclusivo:** `src/views.ts` (solo la parte de menú/sidebar/layout + páginas nuevas de categorías de configuración), CSS público del panel (`public/` o equivalente que use el layout).
- Referencia de diseño: mockup navegable aprobado por el usuario en `/home/claude/ux-mockup/` (ver HTML/CSS ahí, no levantar servidor).
- Entregable: menú Config reorganizado tipo "Panel de control de Windows": categorías → subcategorías → ítems; iconos distintos por opción (no el mismo genérico); sidebar corregido (justificado, no palabras cortadas); cada subcategoría con estado configurado/pendiente/error y % si aplica; toggle de activación de servicios.
- **PROHIBIDO tocar:** help.ts, tutoriales*, wizards/*tutorials*, index.ts, migrate.ts, rbac.ts, social-intel/, tests ajenos.
- Si necesita un dato de estado para las tarjetas de categoría, leer de la BD existente con las funciones ya importables (no modificar index.ts; si hace falta un endpoint, dejar TODO comentado y reportarlo).

### Agente B — Ayuda en pestaña nueva sin sidebar
- **Suyo exclusivo:** `src/help.ts` y vistas de ayuda (verificar `src/tutorials-views.ts`, `src/tutorials-routes.ts`).
- Entregable: toda página de ayuda/tutorial se abre en pestaña nueva (target=_blank) con layout limpio propio (sin sidebar) para maximizar ancho de lectura. No achicar la ventana de lectura.
- **PROHIBIDO tocar:** views.ts, wizards/*tutorials*, index.ts, tutoriales de credenciales (Agente C).

### Agente C — Tutoriales 1:1 con la realidad
- **Suyo exclusivo:** `src/wizards/credential-tutorials.ts`, `src/wizards/service-tutorials.ts`, `src/wizards/tutorials.ts`, `src/tutorials*.ts` (los que existan), y archivos de texto de tutoriales.
- Tareas: (1) normalizar URLs `http://192.168.200.7:4322` → `{PANEL_URL}` o derivado de config.panelUrl (nunca IP hardcodeada); (2) tutorial de email actualizado a la consolidación de 2 canales (comunicación interna vs sistemas de mailing, Reteia Mailing como servicio de campañas tipo Mailchimp, NUNCA SMTP para masivos); (3) referencias a menú viejo → menú nuevo del Agente A (coordenar por contrato: el menú nuevo usa las mismas hrefs `/admin/...` existentes, solo cambia presentación, por lo que los tutoriales deben citar hrefs, no posiciones); (4) botones de copiar deben funcionar (verificar handler JS); (5) revisar tutoriales que el usuario marcó como malos (LinkedIn paso 3 — tenant con empresa+personal juntos, credenciales Member vs Community por separado; Google Business — lista real de APIs: Business Profile Performance, My Business Business Information, etc.; verificación de dominio — de dónde sacar el token; corrector gramatical — de dónde sacar la API key; Google Search Console JSON — permisos exactos de la service account "reteia-pagina@reteia.iam.gserviceaccount.com"). Tono: 100% para dummies, paso a paso.
- **PROHIBIDO tocar:** views.ts, help.ts, index.ts.

### Agente D — Fix seeding RBAC
- **Suyo exclusivo:** `scripts/migrate.ts`, `src/rbac.ts`, tests RBAC.
- Tarea: `scripts/migrate.ts` ~L1695 no siembra `crm.view`/`crm.manage` (catálogo `src/rbac.ts:169-170`). Crear seed idempotente generalizado que garantice que TODO el catálogo de permisos exista en la tabla de la BD (no solo esos dos), con migración segura para tenants existentes + tests.
- **PROHIBIDO tocar:** views.ts, index.ts (salvo que sin ello no compile el fix — mínimo posible y reportado), tutoriales, help, social-intel.

### Agente E — Fix errores tsc (17 errores en 7 archivos)
- **Suyo exclusivo:** `src/index.ts` (solo las líneas necesarias), `src/agentic/judge-gate.test.ts`, tests de orchestrator, `src/launch.test.ts`, `src/apply-wizard-save-sync.test.ts`, `src/agentic/orchestrator-v2.ts` (pre_exec).
- Bugs reales conocidos: `apiKey` vs `api_key` en `src/index.ts:9789` y `:11388`. Resto: errores de tipos/tests de casts.
- Meta: `bunx tsc --noEmit` → 0 errores. No cambiar lógica, solo tipos/casts/nombres de campo.
- **PROHIBIDO tocar:** views.ts (lo toca A), tutoriales (C), help (B), migrate.ts (D).

## Batch 2 (cuando A libere views.ts — lo lanza el orquestador)
- F: inbox fetchers placeholder en 8 redes (`src/social-intel/inbox-fetcher.ts:118-182`: LinkedIn, X, FB, IG, Bluesky, TikTok, Pinterest, Google Business — hoy solo loguean). Implementar fetch real o marcar explícitamente "no soportado por API" en la UI con explicación, según lo que cada plataforma permita.
- G: limpieza de backlogs (solo .md): `BACKLOG.md` raíz y `docs/project/BACKLOG.md` — marcar CW-167 y otros ya implementados, quitar 🚧 de cosas hechas.
- H: disclaimer CONATEL en páginas /py/en de la landing (`comway-FINAL/src/pages/reteia/`), replicando el disclaimer ya existente en castellano.

## No desarrollar (bloqueado por decisión humana)
- git commit/push, merge de `feature/design-system-overhaul`, OAuth apps vivas, publicación real LinkedIn, deploy GoDaddy, GDPR OK humano.
