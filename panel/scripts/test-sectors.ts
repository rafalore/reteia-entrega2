/**
 * test-sectors.ts — Sector map for incremental hash marking (CW-102).
 *
 * Adapted from the SgChat convention "INCREMENTAL HASH MARKING":
 * each sector gets a sha256 over its source + test files, stored in
 * test-markers/<sector>.json. hash match + last run green = FRESH (skip);
 * hash mismatch or no marker = STALE (retest sector). A change to a
 * cross-cutting core file marks ALL sectors STALE.
 *
 * This module is pure config + resolution logic (no I/O side effects) so it
 * can be unit-tested from src/test-state.test.ts.
 *
 * Rules:
 * - Every *.test.ts under src/ MUST belong to exactly one sector (the unit
 *   test enforces this). Add new test files to the map when you add them.
 * - `sourcePrefixes` are base names (no extension) matched against root-level
 *   src/<base>.ts modules. Sub-directory sectors use `sourceDirs`.
 * - Anything not claimed falls into the implicit `misc` sector so the tool
 *   never silently ignores a file; `status` prints unclaimed files as a
 *   warning.
 */

export interface SectorDef {
  /** Human-readable scope, used in reports. */
  description: string;
  /** Root-level test files (base names, e.g. "ads.test.ts" -> "ads"). */
  tests: string[];
  /** Root-level source modules owned by this sector (base names). */
  sourcePrefixes: string[];
  /** Sub-directories (relative to src/) whose files belong to this sector. */
  sourceDirs: string[];
  /** Sub-directory test files are included automatically from sourceDirs. */
}

/** Files that, when changed, invalidate EVERY sector (retest ALL). */
export const CORE_CROSS_CUTTING = [
  'src/db.ts',
  'src/index.ts',
  'src/auth.ts',
  'src/config.ts',
  'src/logger.ts',
  'src/llm.ts',
  'src/tenant.ts',
  'src/tenants.ts',
  'src/security.ts',
  'src/views.ts',
  'test-setup.ts',
  'scripts/migrate.ts',
  'bunfig.toml',
  'package.json',
  'tsconfig.json',
];

export const SECTORS: Record<string, SectorDef> = {
  core: {
    description: 'Platform infra: auth, tenants, security, RBAC, licensing, quotas, editing collisions, PWA/responsive shell',
    tests: [
      'auth', 'tenant', 'tenants', 'logger', 'logger-contract', 'problem', 'http-helpers', 'db-tenant-scope', 'agent-killswitch', 'embed-abstain', 'static-js', 'problem-schema', 'logrecord-schema', 'tenant-bola-probe', 'views-table', 'onboarding', 'onboarding-plan', 'activation-hub', 'twofa',
      'security', 'security-hardening', 'security-scan', 'security-smoke', 'security-audit', 'hardening-audit',
      'rbac-permissions', 'rbac-seed', 'features', 'entitlements', 'license', 'quotas',
      'dashboard', 'updates', 'server-settings', 'media-settings',
      'native-bridge', 'extension-api', 'integration', 'gdpr', 'gdpr-routes', 'embed',
      'client-approval', 'collision', 'collision-integration', 'coediting',
      'draft-locks', 'asset-relations', 'pwa', 'responsive', 'accessibility', 'sidebar-rail', 'menu-llm-item',
      'html-utils', 'social-utils', 'media-upload', 'upload-image-endpoint', 'test-state', 'test-isolation', 'ds-tokens',
      'crypto-safe', 'notifier-recipients', 'wizard-general-save', 'wizard-llm-probe',
      'apply-wizard-save-sync', 'wizard-render-data', 'csrf-legacy-session', 'a11y-audit',
      'copy-buttons', 'no-inline-handlers', 'layout-scripts-syntax',
      'compliance', 'testreport', 'uploads',
      // CW-202 fixes de código (2026-11-12)
      'cw202-media-video-download-assets', 'cw202-media-coediting-review-page', 'cw202-nav-reset-2fa',
      'redteam2-classic-idor', 'redteam2-classic-ratelimit', 'redteam2-classic-secrets',
      'llm-edit-flow',
      'cw163-secret-echo', 'cw163-ratelimit', 'cw163-tenant-scope', 'drafts-tenant-scope',
      'generate-image-result-store', 'public-surface',
      'core-agent-brechas', 'login-2fa-integration', 'llm-owner-gating',
      'setup-checklist', 'status-labels', 'command-palette',
    
      'otel', 'skills-loader',],
    sourcePrefixes: [
      'auth', 'tenant', 'tenants', 'onboarding', 'twofa',
      'security', 'security-hardening', 'security-scan', 'security-smoke', 'security-audit',
      'rbac', 'features', 'entitlements', 'license', 'quotas',
      'dashboard', 'updates', 'server-settings', 'media-settings',
      'native-bridge', 'extension-api', 'integration', 'gdpr', 'embed',
      'client-approval', 'collision', 'collision-integration', 'coediting',
      'draft-locks', 'asset-relations', 'pwa', 'responsive', 'accessibility', 'sidebar-rail', 'menu-llm-item',
      'html-utils', 'social-utils', 'media-upload', 'a11y-checks',
      'setup-checklist', 'status-labels',
    
      'otel', 'observability-routes', 'skills-loader',],
    sourceDirs: [],
  },
  llm: {
    description: 'LLM layer: routing, cache, master prompts, brand voice, research, guardrails, audio',
    tests: [
      'llm-router', 'llm-cache', 'llm-task', 'task-prompts', 'master-prompts',
      'prompt-from-url', 'ssrf-guard', 'admin-generate-prompt', 'brand-voice', 'brand-voice-slop-terms',
      'grammar-checker', 'draft-improver', 'plagiarism', 'ai-writers', 'guardrails',
      'quality-guardrails', 'research', 'research-advisor', 'audio-generation',
      'byok', 'time-context', 'llm-guardrails-prompt', 'llm-router-default', 'embedding-space',
      'redteam2-classic-ssrf', 'content-routes-review',
      'llm-carrusel', 'llm-schema', 'llm-cag', 'evals', 'lora-pipeline',
      'llm-groq', 'slm-precompress', 'llm-fallback-chain',
    ],
    sourcePrefixes: [
      'llm-router', 'llm-cache', 'llm-task', 'task-prompts', 'master-prompts',
      'prompt-from-url', 'ssrf-guard', 'admin-generate-prompt', 'brand-voice',
      'grammar-checker', 'draft-improver', 'plagiarism', 'ai-writers', 'guardrails',
      'quality-guardrails', 'research', 'research-advisor', 'audio-generation',
      'llm', 'byok', 'time-context', 'evals', 'evals-store', 'evals-routes',
      'lora-pipeline', 'lora-adapter-routes',
    ],
    sourceDirs: [],
  },
  agents: {
    description: 'Agentic runtime v1+v2: goal runner, orchestrator, planner/supervisor, agentic routes',
    tests: ['agentic-approvals-routes', 'agentic-routes', 'agentic-triggers', 'agent-reach', 'tot-planner', 'reflexion', 'tool-intent-guard', 'tool-intent-guard-redteam'],
    sourcePrefixes: ['agentic-approvals-routes', 'agentic-routes', 'agentic-triggers', 'agent-reach', 'tot-planner', 'reflexion', 'tool-intent-guard'],
    sourceDirs: ['agents'],
  },
  agentic: {
    description: 'CW-156 agentic LLM attack defenses: injection scanner/spotlighting, tool safety, honey token, judge gate, memory poisoning, error sanitization',
    tests: ['memory-security', 'error-sanitize', 'redteam2-agentic-scan-bypass', 'redteam2-agentic-memory-poisoning'],
    sourcePrefixes: ['memory', 'memory-security', 'error-sanitize'],
    sourceDirs: ['agentic'],
  },
  social: {
    description: 'Social networks, publishing, inbox/community, campaigns, hashtags, editor',
    tests: [
      'twitter', 'facebook', 'instagram', 'instagram-carousel-insights', 'instagram-comments-inbox', 'instagram-audience-insights-ui', 'bluesky', 'mastodon', 'threads',
      'tiktok', 'tiktok-shop', 'pinterest', 'youtube', 'twitch', 'reddit', 'telegram', 'linkedin', 'linkedin-app-settings',
      'whatsapp', 'crosspost', 'launch', 'launch-wizard-backend', 'launch-wizard-view', 'linkinbio', 'slack', 'envialosimple', 'envialosimple-routes', 'hashtags',
      'bulk-schedule', 'rss', 'editor', 'templates', 'campaigns',
      'case-studies', 'advocacy', 'social-proof', 'socialcore-kit', 'saved-replies', 'reviews',
      'cw202-publish-reddit', 'cw202-hashtags-seed-cleanup',
      'community-ui', 'inbox', 'confirm-dialog',
      'facebook-video', 'google-business', 'integration-endpoints', 'caption-lint', 'content-studio',
      'content-studio-ui', 'content-studio-repo-techniques',
    ],
    sourcePrefixes: [
      'twitter', 'facebook', 'instagram', 'instagram-comments', 'bluesky', 'mastodon', 'threads',
      'tiktok', 'tiktok-shop', 'pinterest', 'youtube', 'twitch', 'reddit', 'telegram', 'linkedin', 'linkedin-app-settings',
      'whatsapp', 'crosspost', 'launch', 'launch-wizard-backend', 'launch-wizard-view', 'linkinbio', 'slack', 'envialosimple', 'envialosimple-routes', 'hashtags',
      'bulk-schedule', 'rss', 'editor', 'templates', 'campaigns',
      'case-studies', 'advocacy', 'social-proof', 'socialcore-kit', 'saved-replies', 'reviews',
      'cw202-publish-reddit', 'cw202-hashtags-seed-cleanup',
      'community-ui', 'inbox', 'confirm-dialog',
      'facebook-video', 'google-business', 'integration-endpoints', 'caption-lint', 'content-studio',
    ],
    sourceDirs: [],
  },
  'mailing-studio': {
    description: 'CW-190 Reteia Mailing completo: motor IA de campañas, plantillas locales, Mailing Studio (compose, A/B, tracking)',
    tests: ['mailing-ai', 'mailing-templates-store', 'mailing-studio'],
    sourcePrefixes: ['mailing-ai', 'mailing-templates-store', 'mailing-studio-routes'],
    sourceDirs: [],
  },
  'omnichannel': {
    description: 'CW-191 Centro omnicanal: un brief → todos los canales, drafts, aprobación humana, programación',
    tests: ['omnichannel', 'omni-seguimiento', 'cw202-campaign-thread-link', 'cw202-omni-template-picker'],
    sourcePrefixes: ['omnichannel-routes', 'omni-status', 'cw202-campaign-thread-link', 'cw202-omni-template-picker'],
    sourceDirs: [],
  },
  'social-intel': {
    description: 'Social intelligence: predictor, creative rank, calendar, competitor benchmark, best time',
    tests: ['competitor-benchmark', 'best-time-to-post', 'competitors-gaps'],
    sourcePrefixes: ['competitor-benchmark', 'best-time-to-post'],
    sourceDirs: ['social-intel'],
  },
  knowledge: {
    description: 'Knowledge base: connectors, RAG, prompt factory',
    tests: ['rag-hybrid', 'graphrag'],
    sourcePrefixes: ['rag-hybrid', 'graphrag', 'graphrag-routes'],
    sourceDirs: ['knowledge'],
  },
  cowork: {
    description: 'Co-Work / Zero Blind Buttons: intent, skills, HITL proposals, hash-chained trace (GNORM CW)',
    tests: [],
    sourcePrefixes: ['agent-killswitch'],
    sourceDirs: ['cowork'],
  },
  mcp: {
    description: 'MCP server and account linking',
    tests: ['mcp', 'mcp-accounts', 'config-mcp-env-override'],
    sourcePrefixes: ['mcp', 'mcp-accounts'],
    sourceDirs: ['mcp'],
  },
  wizards: {
    description: 'Setup wizards',
    tests: ['wizards', 'wizards-progress-indicator'],
    sourcePrefixes: ['wizards', 'wizards-progress-indicator'],
    sourceDirs: ['wizards'],
  },
  billing: {
    description: 'Billing and provider credits',
    tests: [],
    sourcePrefixes: [],
    sourceDirs: ['billing'],
  },
  reports: {
    description: 'Reports and test reports',
    tests: ['test-reports'],
    sourcePrefixes: ['test-reports', 'reports'],
    sourceDirs: ['reports'],
  },
  gauntlet: {
    description: 'Agentic gauntlet / stress harness',
    tests: [],
    sourcePrefixes: [],
    sourceDirs: ['gauntlet'],
  },
  seo: {
    description: 'SEO/GEO: geo setup, search verification, UTM, editor SEO blog',
    tests: ['geo', 'search-verification', 'utm', 'seo-editor'],
    sourcePrefixes: ['geo', 'search-verification', 'utm', 'seo-editor'],
    sourceDirs: [],
  },
  connectors: {
    description: 'External connectors: WordPress, CRM, email, webhooks, jobs, Looker Studio, backup destinations',
    tests: [
      'wordpress-connector', 'crm-connectors', 'influencer-crm', 'looker-studio',
      'email-sender', 'email-templates', 'automation-webhooks', 'webhooks', 'webhook-dedupe',
      'email-channel-reteamailing',
      'jobs', 'jobs-routes', 'backup', 'redteam2-classic-webhooks',
      'cw202-nav-slack-signing-secret', 'kimi-g3-review',
    ],
    sourcePrefixes: [
      'wordpress-connector', 'crm-connectors', 'influencer-crm', 'looker-studio',
      'email-sender', 'email-templates', 'automation-webhooks', 'webhooks', 'webhook-dedupe',
      'jobs', 'jobs-routes', 'backup',
    ],
    sourceDirs: [],
  },
  routes: {
    description: 'Routes, modules, in-panel docs viewer, settings UI',
    tests: ['api-docs', 'docs', 'docs-chat', 'docs-feedback', 'help', 'modules', 'modules-ui', 'forms-settings-ui', 'config-hub', 'config-hub-completo', 'layout-help-chat', 'cw202-nav-agentic-sidebar', 'cw202-nav-llm-adapters-hub', 'cw202-nav-notifier-settings', 'cw202-menu-copys'],
    sourcePrefixes: ['api-docs', 'docs', 'docs-chat', 'docs-feedback', 'help', 'modules', 'modules-ui', 'forms-settings-ui', 'config-hub', 'config-hub-completo', 'layout-help-chat', 'cw202-nav-agentic-sidebar', 'cw202-nav-llm-adapters-hub', 'cw202-nav-notifier-settings', 'cw202-menu-copys'],
    sourceDirs: [],
  },
  repurposing: {
    description: 'Content repurposing and recycling',
    tests: ['repurposing', 'repurposing-integration', 'recycling'],
    sourcePrefixes: ['repurposing', 'repurposing-integration', 'recycling'],
    sourceDirs: [],
  },
  ads: {
    description: 'Ads module: AI, UI, job queue, rate limiter, comment sync, Instagram boost',
    tests: ['ads', 'ads-ai', 'ads-ui', 'ads-video', 'ads-tenant-refs', 'ads-instagram-boost', 'ads-job-queue', 'ads-rate-limiter', 'ad-comments'],
    sourcePrefixes: ['ads', 'ads-ai', 'ads-ui', 'ads-video', 'ads-tenant-refs', 'ads-instagram-boost', 'ads-job-queue', 'ads-rate-limiter', 'ad-comments'],
    sourceDirs: [],
  },
  media: {
    description: 'Product tour and video tutorials',
    tests: ['tour', 'tutorials'],
    sourcePrefixes: ['tour', 'tutorials'],
    sourceDirs: [],
  },
  deploy: {
    description: 'Deploy targets / websites',
    tests: ['websites', 'cw202-deploy-endpoint-cleanup'],
    sourcePrefixes: ['websites', 'cw202-deploy-endpoint-cleanup'],
    sourceDirs: [],
  },
  crm: {
    description: 'Generic CRM via MCP: canonical model, field mapping, lead ingest, linkage',
    tests: [],
    sourcePrefixes: [],
    sourceDirs: ['crm'],
  },
  visual: {
    description: 'Visual regression: PNG decoder/diff (src/visual) + screenshot harness (scripts/visual-regression.ts)',
    tests: [],
    sourcePrefixes: [],
    sourceDirs: ['visual'],
  },
};

export const MISC_SECTOR = 'misc';

/** Test files under these prefixes are handled by their sector's sourceDirs. */
const SUBDIR_TEST_SECTORS = ['cowork', 'agents', 'agentic', 'knowledge', 'social-intel', 'mcp', 'wizards', 'billing', 'reports', 'gauntlet', 'crm', 'visual'];

export interface SectorResolution {
  /** sector name -> sorted list of owned relative paths (tests + sources). */
  files: Record<string, string[]>;
  /** files not claimed by any sector (land in misc). */
  unclaimed: string[];
}

/**
 * Resolve which sector owns a given repo-relative file path.
 * Pure function; the caller enumerates the filesystem.
 */
export function sectorForFile(relPath: string): string {
  const m = relPath.match(/^src\/([^/]+)\.test\.ts$/);
  if (m) {
    const base = m[1];
    for (const [name, def] of Object.entries(SECTORS)) {
      if (def.tests.includes(base)) return name;
    }
    return MISC_SECTOR;
  }
  const sub = relPath.match(/^src\/([^/]+)\/[^/]+\.test\.ts$/);
  if (sub && SUBDIR_TEST_SECTORS.includes(sub[1])) return sub[1];
  if (relPath.endsWith('.test.ts')) return MISC_SECTOR;

  const src = relPath.match(/^src\/([^/]+)\.ts$/);
  if (src) {
    const base = src[1];
    for (const [name, def] of Object.entries(SECTORS)) {
      if (def.sourcePrefixes.includes(base)) return name;
    }
    return MISC_SECTOR;
  }
  const srcSub = relPath.match(/^src\/([^/]+)\//);
  if (srcSub && SUBDIR_TEST_SECTORS.includes(srcSub[1])) return srcSub[1];
  if (relPath === 'scripts/visual-regression.ts') return 'visual';
  if (relPath.startsWith('src/') || relPath.startsWith('scripts/')) return MISC_SECTOR;
  return MISC_SECTOR;
}

/** Collect files per sector from an explicit list of repo-relative paths. */
export function resolveSectors(allFiles: string[]): SectorResolution {
  const files: Record<string, string[]> = {};
  const unclaimed: string[] = [];
  for (const f of allFiles) {
    const sector = sectorForFile(f);
    (files[sector] ??= []).push(f);
    if (sector === MISC_SECTOR && !unclaimed.includes(f)) unclaimed.push(f);
  }
  for (const list of Object.values(files)) list.sort();
  return { files, unclaimed: unclaimed.sort() };
}
