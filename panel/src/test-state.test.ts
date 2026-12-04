/**
 * test-state.test.ts — Unit tests for incremental hash marking (CW-102).
 *
 * Covers: sector map resolution, full-repo coverage of every *.test.ts,
 * hasher determinism, FRESH/STALE transitions and core cross-cutting
 * invalidation, using a synthetic mini-repo under a temp dir.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_CROSS_CUTTING, MISC_SECTOR, SECTORS, resolveSectors, sectorForFile } from '../scripts/test-sectors';
import { computeState, hashFiles, writeMarkers } from '../scripts/test-state';

const PANEL_ROOT = join(import.meta.dir, '..');

describe('sector map', () => {
  test('root test files map to their sector', () => {
    expect(sectorForFile('src/ads.test.ts')).toBe('ads');
    expect(sectorForFile('src/auth.test.ts')).toBe('core');
    expect(sectorForFile('src/llm-router.test.ts')).toBe('llm');
  });

  test('sub-directory tests map to the sub-directory sector', () => {
    expect(sectorForFile('src/agents/goal-runner.test.ts')).toBe('agents');
    expect(sectorForFile('src/knowledge/prompt-factory.test.ts')).toBe('knowledge');
    expect(sectorForFile('src/social-intel/predictor.test.ts')).toBe('social-intel');
  });

  test('unclaimed files land in misc', () => {
    expect(sectorForFile('src/blog.ts')).toBe(MISC_SECTOR);
    expect(sectorForFile('src/markdown.ts')).toBe(MISC_SECTOR);
  });

  test('resolveSectors groups and reports unclaimed', () => {
    const { files, unclaimed } = resolveSectors([
      'src/ads.test.ts',
      'src/ads.ts',
      'src/blog.ts',
      'src/agents/orchestrator-v2.ts',
      'src/agents/orchestrator-v2.test.ts',
    ]);
    expect(files.ads).toEqual(['src/ads.test.ts', 'src/ads.ts']);
    expect(files.agents).toEqual(['src/agents/orchestrator-v2.test.ts', 'src/agents/orchestrator-v2.ts']);
    expect(unclaimed).toEqual(['src/blog.ts']);
  });

  test('every real src test file belongs to a named (non-misc) sector', () => {
    const glob = new Bun.Glob('src/**/*.test.ts');
    const testFiles = [...glob.scanSync({ cwd: PANEL_ROOT })].sort();
    expect(testFiles.length).toBe(366); // control 04/12/2026 (2030 CW19 C19-d4c315/d1d2e4): + cowork/report-consistency (sector cowork) — control 03/12/2026 (2030 CW19 F4-F6): + cowork/audit-r4 (sector cowork) — control 03/12/2026 (kimi review g1): + ads-tenant-refs (ads) — control 03/12/2026 (kimi review g5): + gdpr-routes (core) — control 03/12/2026 (kimi g3 review): + kimi-g3-review (connectors) — control 03/12/2026 (kimi review g2): + content-routes-review (llm) — control 03/12/2026 (GNORM CW Co-Work): + cowork/trace-export + cowork/queue + cowork/social-reply + cowork/legacy-gate + cowork/evidence + static-js + cowork/hardening + agent-killswitch + embed-abstain (core) + llm-fallback-chain (llm) + cowork/gandalf + cowork/parity (sector cowork) + mcp/cowork-mcp (mcp) — control 28/11/2026 (GNORM N51): + logrecord-schema (zod source == contrato logrecord.v1) — control 28/11/2026 (GNORM N47, A280): + tenant-bola-probe (prueba cross-tenant en CI) — control 28/11/2026 (GNORM N22): + problem-schema (zod source == contrato problem.v1) — control 28/11/2026 (GNORM N18/N19/N23/N30/N35/N41): + views-table: + logger + logger-contract + problem + http-helpers + db-tenant-scope (IDOR lecturas por id) (sector core: redacción contrato logrecord 1.2.0, fixtures compartidas con Veneia) — control 12/11/2026 (Groq + slm_precompress): + llm-groq + slm-precompress (sector llm) — control 12/11/2026 (CW-202 fixes de código, 13 archivos): + cw202-publish-reddit + cw202-campaign-thread-link + cw202-omni-template-picker (PUB) + cw202-media-video-download-assets + cw202-media-coediting-review-page (MEDIA) + cw202-nav-agentic-sidebar + cw202-nav-llm-adapters-hub + cw202-nav-reset-2fa + cw202-nav-notifier-settings + cw202-nav-slack-signing-secret (NAV) + cw202-menu-copys + cw202-hashtags-seed-cleanup + cw202-deploy-endpoint-cleanup (CLEAN) — control 12/11/2026 (CW-202 wizards de cobertura completa): + equipo-accesos + contenido-avanzado + audiencia + multimedia + analitica + conocimiento + api-acceso + marca-blanca + agentes-autonomos + ajustes-sistema (los 10, sector wizards) — control 12/11/2026 (wizards IA SOTA): + wizards/ia-sota (sector wizards: wizard de activación de los 8 módulos IA SOTA + paso inteligencia-artificial en onboarding) + upload-image-endpoint (agente paralelo) // control 11/11/2026 (Reteia 100% SOTA fases 1-5): + llm-carrusel + llm-schema + llm-cag + rag-hybrid + graphrag + evals + tot-planner + reflexion + otel + skills-loader + tool-intent-guard + lora-pipeline + mcp/streamable-http // control 25/10/2026 (tres piezas UX: checklist setup + palette + status labels): + setup-checklist + status-labels + command-palette (sector core) // control 25/10/2026 (CW-191 unificación UX): + omni-seguimiento (omnichannel: tab Seguimiento default + humanStatus + tab Estudio + redirect /admin/content-studio) + menu-llm-item y sidebar-rail (agente paralelo, sector core) // control 21/10/2026 (CW-190/191 Reteia Mailing completo + Centro omnicanal): + mailing-ai + mailing-templates-store + mailing-studio (mailing-studio) + omnichannel (omnichannel) // control 21/10/2026 (CW-187/188 Instagram): + brand-voice-slop-terms (social: columna slop_terms en brand_voice_profiles + textarea en UI + detección del linter) + instagram-audience-insights-ui (social: card de insights en detalle de cuenta IG, refresh POST /admin/instagram/:id/insights/refresh, nunca renderiza país) // control 21/10/2026 (CW-186 hub de configuración completo): + config-hub-completo (routes: 14 secciones con permisos de catálogo, tarjetas nuevas con helpLink, sidebar fail-closed y "Config. avanzada" a /admin/system) // control 21/10/2026 (Técnicas del repo instagram-agent-skill portadas al Content Studio): + content-studio-repo-techniques (social: HOOK_FORMULAS 26 fórmulas + PROFILE_RUBRIC 12 ítems/100 pts + COVERED_BY_FEATURES + enriquecimientos de prompts) // control 21/10/2026 (Estudio de contenido, Agente B): + content-studio-ui (social: contentStudioPage en views.ts + ruta GET /admin/content-studio con hasFeatureForRequest('content_studio')) // control 21/10/2026 (Content Studio CW): + content-studio (social: 13 playbooks de especialista + runner con cadena de fallback real + 3 rutas /admin/api/content-studio/* con toggle DEFAULT_OFF) // control 21/10/2026 (CW-126 bandeja comentarios Instagram, patrón LinkedIn CW-110): + instagram-comments-inbox (social: instagram-comments.ts connector replies/hide Graph API + vista) // control 21/10/2026 (CW-125 carrusel + insights enriquecidos + audiencia Instagram): + instagram-carousel-insights (social) // control 21/10/2026 (CW-127 linter de caption): + caption-lint (social) // control 21/10/2026 (CSP estricto: sin handlers inline): + no-inline-handlers (core: guard de páginas migradas a delegación data-action/data-copy — prerequisito del CSP sin 'unsafe-inline') // control 21/10/2026 (botón "Analizar gaps" 404): + competitors-gaps (social-intel: eliminación de competitorsIntelPage muerta + lock de ausencia del fetch roto) // control 21/10/2026 (CW-185 boost Instagram pago real): + ads-instagram-boost (ads: cola boost_push, object_story_id, reintento idempotente) // control 21/10/2026 (fix editar proveedor LLM): + llm-edit-flow (core: circuito completo del bug "Editar vuelve a la ventana anterior" — links a /admin/settings/llm y form de edición con hidden input id) y + llm-owner-gating (core, drift del swarm) // control 20/10/2026 (CW-183 + swarm de cierre): +10 tests nuevos del swarm (wizards-onboarding-registry, wizards-validate, wizards-social-test, wizards-llm-model-select, wizards-email-channel, integration-endpoints, facebook-video, core-agent-brechas, google-business, login-2fa-integration y resto de dominio wizards/subdirs) — 5 mapeados a sectores nombrados en scripts/test-sectors.ts (core: core-agent-brechas + login-2fa-integration; social: facebook-video + google-business + integration-endpoints) y 5 por regla de subdirectorio (wizards/) // histórico: + help (rutas: catálogo de ayuda en pantalla) + config-hub + layout-help-chat (rutas: hub de configuración + FAB ayuda) + rbac-seed (core: catálogo de permisos) + social-intel/inbox-fetcher (subdir social-intel) // + copy-buttons (CW-181 helper global de copiar) // + test-isolation (CW-179 aislamiento de tests de la DB prod) // real count incl. uncommitted drift (+2 sobre el último pin) + sidebar-rail (CW-178 modo rail sidebar) // + ads-video (CW-169 subida resumible de video a Meta Ads + scoping multi-tenant) // + a11y-audit (WCAG 2.2 AA audit runner tests) + compliance/testreport/uploads (GAP humano + reportes previos) + seo-editor (CW-174 editor SEO blog: campos frontmatter + scorer + UI) // + launch-wizard-backend + launch-wizard-view (CW-173 wizard de lanzamiento 5 pasos: imágenes por destino, header email, calendario unificado) // + launch (CW-172 lanzamiento unificado) + wizard-llm-probe (CW-171) + apply-wizard-save-sync + wizard-render-data + csrf-legacy-session (drift reciente) // + envialosimple + envialosimple-routes (integración EnvialoSimple esmsv) + 2 pre-existing unaccounted (drift corregido al total real) // 158 pre-CW-102 + this mechanism's own test + service-tools (CW-106) + tenant-tools (CW-108) + linkedin (CW-110) + tiktok-shop (CW-120) + confirm-dialog (CW-53) + ai-writers (CW-22) + security-audit (CW-44) + byok (CW-84) + onboarding (CW-82) + odoo-tools (CW-83) + credential-tutorials (CW-125) + service-tutorials (CW-126) + tutorial-shots (CW-128) + onboarding-plan (CW-130) + activation-hub (CW-130) + run-rate-limit (CW-131) + red-team (CW-132) + crm ingest/linkage/matching/service/store (CW-81) + crm web lead capture (CW-81) + harness-isolation (CW-133) + mcp client isError regression (CW-81) + agui-events/agui-monitor-feature/agui-monitor-server (CW-134) + ds-tokens (CW-135) + time-context (contexto temporal tenant) + llm-guardrails-prompt (frases prohibidas al LLM) + crypto-safe (CW-136 Slack encriptado) + notifier-recipients (CW-136 email_to/from) + wizard-general-save (CW-136 admin persist) + llm-router-default (CW-136 is_default + cost_cap mensual) + visual/png-diff (sector visual: decoder PNG movido desde scripts/ para entrar al discovery de bun test y al hash marking) + home-tools/home-chat (CW-138 H1/H2) + home-brief/home-view (CW-138 H3/H4) + home-agentico wizard (CW-138 H5) + home-isolation (CW-138 H6.1) + ops-emitter (CW-139 emisor NotifierEvent@1.0.0) + inbound-notify (CW-140 router avisos inbound) + backup (CW-141 test de conexión SFTP/S3) + lead-responsibles (CW-144 ABM responsables area) + ssrf-guard (defensa SSRF prompt-from-url) + webhook-dedupe (idempotencia/timestamp webhooks) + orchestrator-v2-limits (límites duros de agente) + hardening-audit (regresiones post-auditoría multi-tenant: requireOwner, LFI/SSRF, scoping de memoria, sniffing de imágenes) + CW-156 agentic hardening (src/agentic: injection-scan/honey-token/tool-safety/judge-gate + mcp/tool-metadata-guard + mcp/server-tool-poisoning + agents/orchestrator-v2-tool-safety + memory-security + error-sanitize) + redteam2 classic (idor/ratelimit/secrets/ssrf/webhooks, Front A: 5 archivos) + redteam2 agentic (scan-bypass/memory-poisoning en raíz + orchestrator-bypass en agents/, Front B) + semantic-guard + semantic-guard-integration (CW-161) + drafts-tenant-scope (CW-93 IDOR red-team)
    const misc = testFiles.filter((f) => sectorForFile(f) === MISC_SECTOR);
    expect(misc).toEqual([]);
    // no duplicate ownership: each file resolves to exactly one sector by construction
    const { files } = resolveSectors(testFiles);
    const assigned = Object.values(files).flat();
    expect(assigned.sort()).toEqual(testFiles);
  });

  test('sector test lists reference existing test files', () => {
    const glob = new Bun.Glob('src/**/*.test.ts');
    const onDisk = new Set([...glob.scanSync({ cwd: PANEL_ROOT })].map((f) => f.replace(/^src\//, '').replace(/\.test\.ts$/, '')));
    for (const [name, def] of Object.entries(SECTORS)) {
      for (const base of def.tests) {
        expect(onDisk.has(base)).toBe(true);
      }
    }
  });
});

describe('hash marking on a synthetic repo', () => {
  let repo: string;
  let markers: string;

  const write = (rel: string, content: string) => {
    const path = join(repo, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, content);
  };

  beforeEach(() => {
    repo = mkdtempSync('/tmp/test-state-');
    markers = join(repo, 'markers');
    process.env.MARKERS_DIR = markers;
    // minimal synthetic tree: one core file, two sectors, one misc source
    write('src/auth.ts', 'export const auth = 1;');
    write('src/auth.test.ts', 'test("auth", () => {});');
    write('src/ads.ts', 'export const ads = 1;');
    write('src/ads.test.ts', 'test("ads", () => {});');
    write('src/blog.ts', 'export const blog = 1;');
  });

  afterEach(() => {
    delete process.env.MARKERS_DIR;
    rmSync(repo, { recursive: true, force: true });
  });

  test('no markers -> everything STALE', () => {
    const report = computeState(repo);
    expect(report.sectors.every((s) => s.status === 'STALE')).toBe(true);
    expect(report.staleTestFiles).toContain('src/auth.test.ts');
    expect(report.staleTestFiles).toContain('src/ads.test.ts');
  });

  test('after update -> FRESH; change one file -> only its sector STALE', () => {
    writeMarkers(repo);
    let report = computeState(repo);
    expect(report.sectors.filter((s) => s.sector === 'ads')[0].status).toBe('FRESH');
    expect(report.sectors.filter((s) => s.sector === 'core')[0].status).toBe('FRESH');

    write('src/ads.ts', 'export const ads = 2;');
    report = computeState(repo);
    expect(report.sectors.filter((s) => s.sector === 'ads')[0].status).toBe('STALE');
    expect(report.sectors.filter((s) => s.sector === 'core')[0].status).toBe('FRESH');
    expect(report.staleTestFiles).toEqual(['src/ads.test.ts']);
    expect(report.freshTestFiles).toEqual(['src/auth.test.ts']);
  });

  test('core cross-cutting change -> ALL STALE', () => {
    write('src/db.ts', 'export const db = 1;');
    writeMarkers(repo);
    write('src/db.ts', 'export const db = 2;');
    const report = computeState(repo);
    expect(report.allStale).toBe(true);
    expect(report.sectors.every((s) => s.status === 'STALE')).toBe(true);
  });

  test('new unclaimed source file -> misc STALE, others FRESH', () => {
    writeMarkers(repo);
    write('src/markdown.ts', 'export const md = 1;');
    const report = computeState(repo);
    expect(report.sectors.filter((s) => s.sector === MISC_SECTOR)[0].status).toBe('STALE');
    expect(report.sectors.filter((s) => s.sector === 'ads')[0].status).toBe('FRESH');
  });

  test('hashFiles is deterministic and content-sensitive', () => {
    const h1 = hashFiles(repo, ['src/ads.ts', 'src/auth.ts']);
    const h2 = hashFiles(repo, ['src/auth.ts', 'src/ads.ts']);
    expect(h1).toBe(h2);
    write('src/ads.ts', 'export const ads = 99;');
    expect(hashFiles(repo, ['src/ads.ts', 'src/auth.ts'])).not.toBe(h1);
  });

  test('core cross-cutting list references real files', () => {
    const { existsSync } = require('node:fs');
    for (const f of CORE_CROSS_CUTTING) {
      expect(existsSync(join(PANEL_ROOT, f))).toBe(true);
    }
  });
});
