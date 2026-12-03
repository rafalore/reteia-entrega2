/**
 * tutorial-shots.ts - Real screenshot registry + manifest for the embedded
 * wizard tutorials (CW-128).
 *
 * Every wizard step that embeds a tutorial panel (CW-125/126/127) is
 * registered here as a "window" (wizard + step). The capture script
 * (scripts/capture-tutorial-shots.ts) spawns the REAL panel server on a
 * temporary seeded DB, logs in with a real admin session and navigates each
 * window's route with Playwright (chromium, 1440px desktop viewport),
 * storing the PNG in public/docs-shots/ plus content hashes in
 * public/docs-shots/manifest.json. renderTutorialPanel shows the captured
 * window next to the tutorial steps, so operators see the REAL panel, not
 * an illustration.
 *
 * Freshness: the strict "UI changed" gate lives in the capture script's
 * --check mode (real re-navigation + pixel diff, threshold 0.15%);
 * tutorial-shots.test.ts validates the manifest structure and PNG integrity.
 * Windows not captured yet stay registered as 'pending' and are exempt
 * (with a visible warning) until someone captures them.
 *
 * This module is pure data + fs helpers: it must not import the wizard
 * definitions (that would create an import cycle), so callers pass the
 * resolved wizard objects in.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

export const PANEL_ROOT = resolve(import.meta.dir, '../..');
export const SHOTS_DIR_REL = 'public/docs-shots';
export const SHOTS_MANIFEST_REL = 'public/docs-shots/manifest.json';
/** Served via the /static/* route fallback to the public root (index.ts). */
export const SHOTS_PUBLIC_BASE = '/static/docs-shots';
export const SHOT_VIEWPORT = { width: 1440, height: 900 } as const;

/**
 * One wizard step window that embeds a tutorial panel. `key` is
 * `${wizardId}:${stepId}`. Several windows may show the same tutorial
 * (e.g. the Meta tutorial appears in facebook, instagram and threads):
 * renderTutorialPanel picks the first captured window for that tutorial.
 */
export interface TutorialShotWindow {
  key: string;
  wizardId: string;
  stepId: string;
  tutorialId: string;
}

export type TutorialShotStatus = 'captured' | 'pending';

/**
 * CW-130: PARITY shared freshness-marker shape. Field names match the
 * cross-system contract (SgChat First-Run parity): hashes are deterministic
 * by content — NO timestamps inside any hash — and `updated_ts` is plain
 * metadata (never hashed). `src_hash` is the md5 of the REAL navigated page
 * HTML (CSP nonces stripped — they are random per request); `shot_sha256`
 * is the sha256 of the PNG file. Both are written by the real-navigation
 * capture script (scripts/capture-tutorial-shots.ts).
 */
export interface TutorialShotEntry {
  key: string;
  wizardId: string;
  stepId: string;
  tutorialId: string;
  status: TutorialShotStatus;
  /** Repo-relative PNG path ('' while pending). */
  shot: string;
  /** sha256 of the PNG file (deterministic content hash). */
  shot_sha256: string;
  /** md5 of the REAL navigated page HTML (nonces stripped; '' while pending). */
  src_hash: string;
  /** ISO timestamp of the last real capture ('' while pending). Metadata only. */
  updated_ts: string;
  /**
   * Real panel route captured for this window (e.g.
   * '/admin/wizard/facebook?step=2'). '' for legacy entries captured before
   * the field existed; the capture script rewrites it on every run.
   */
  route: string;
  /** Optional capture diagnostic (missing wizard/route, no embedded panel…). */
  note?: string;
  alt: string;
}

export interface TutorialShotsManifest {
  generatedAt: string;
  viewport: { width: number; height: number };
  entries: TutorialShotEntry[];
}

/**
 * Registry of every wizard step that embeds a tutorial panel (CW-125 OAuth
 * tutorials, CW-126 service tutorials, CW-127 usage guides). Mirrors the
 * WIZARD_EMBEDS drift guards of credential-tutorials.test.ts and
 * service-tutorials.test.ts — keep them in sync when adding embeds.
 */
export const TUTORIAL_SHOT_WINDOWS: TutorialShotWindow[] = [
  // CW-126/127 service + usage tutorials.
  { key: 'general:notifications', wizardId: 'general', stepId: 'notifications', tutorialId: 'slack' },
  { key: 'wordpress:credentials', wizardId: 'wordpress', stepId: 'credentials', tutorialId: 'wordpress' },
  { key: 'ai-writers:writesonic', wizardId: 'ai-writers', stepId: 'writesonic', tutorialId: 'writesonic' },
  { key: 'ai-writers:copyai', wizardId: 'ai-writers', stepId: 'copyai', tutorialId: 'copyai' },
  { key: 'ai-writers:rytr', wizardId: 'ai-writers', stepId: 'rytr', tutorialId: 'rytr' },
  { key: 'ai-writers:simplified', wizardId: 'ai-writers', stepId: 'simplified', tutorialId: 'simplified' },
  { key: 'byok:credenciales', wizardId: 'byok', stepId: 'credenciales', tutorialId: 'byok' },
  { key: 'llm:apikey', wizardId: 'llm', stepId: 'apikey', tutorialId: 'llm' },
  { key: 'mcp:security', wizardId: 'mcp', stepId: 'security', tutorialId: 'mcp' },
  { key: 'onboarding:odoo', wizardId: 'onboarding', stepId: 'odoo', tutorialId: 'odoo-mcp' },
  { key: 'automation:outbound', wizardId: 'automation', stepId: 'outbound', tutorialId: 'automation-webhooks' },
  { key: 'ads-onboarding:oauth', wizardId: 'ads-onboarding', stepId: 'oauth', tutorialId: 'ads-oauth' },
  { key: 'email:credentials', wizardId: 'email', stepId: 'credentials', tutorialId: 'email-smtp' },
  { key: 'email-channel:credentials', wizardId: 'email-channel', stepId: 'credentials', tutorialId: 'email-campaigns' },
  { key: 'grammar:primary', wizardId: 'grammar', stepId: 'primary', tutorialId: 'languagetool' },
  { key: 'seo:gsc', wizardId: 'seo', stepId: 'gsc', tutorialId: 'seo' },
  { key: 'research:apis', wizardId: 'research', stepId: 'apis', tutorialId: 'research' },
  { key: 'plagiarism:copyleaks', wizardId: 'plagiarism', stepId: 'copyleaks', tutorialId: 'copyleaks' },
  { key: 'search-verification:token', wizardId: 'search-verification', stepId: 'token', tutorialId: 'search-verification' },
  { key: 'bluesky:credentials', wizardId: 'bluesky', stepId: 'credentials', tutorialId: 'bluesky' },
  { key: 'mastodon:credentials', wizardId: 'mastodon', stepId: 'credentials', tutorialId: 'mastodon' },
  { key: 'telegram:credentials', wizardId: 'telegram', stepId: 'credentials', tutorialId: 'telegram' },
  { key: 'reddit:app', wizardId: 'reddit', stepId: 'app', tutorialId: 'reddit' },
  { key: 'twitch:app', wizardId: 'twitch', stepId: 'app', tutorialId: 'twitch' },
  { key: 'brand:identity', wizardId: 'brand', stepId: 'identity', tutorialId: 'brand' },
  { key: 'templates:intro', wizardId: 'templates', stepId: 'intro', tutorialId: 'templates' },
  { key: 'modules:company-size', wizardId: 'modules', stepId: 'company-size', tutorialId: 'modules' },
  { key: 'prompts:intro', wizardId: 'prompts', stepId: 'intro', tutorialId: 'prompts' },
  { key: 'ai-writers:manual', wizardId: 'ai-writers', stepId: 'manual', tutorialId: 'ai-writers-manual' },
  // CW-138 (H5): agentic home usage guide (own wizard + general first-run opt-in).
  { key: 'home-agentico:activar', wizardId: 'home-agentico', stepId: 'activar', tutorialId: 'home-agentico' },
  { key: 'general:home-agentico', wizardId: 'general', stepId: 'home-agentico', tutorialId: 'home-agentico' },
  // CW-125 platform OAuth tutorials (Meta/Google appear in several windows).
  { key: 'facebook:credentials', wizardId: 'facebook', stepId: 'credentials', tutorialId: 'meta' },
  { key: 'instagram:credentials', wizardId: 'instagram', stepId: 'credentials', tutorialId: 'meta' },
  { key: 'threads:credentials', wizardId: 'threads', stepId: 'credentials', tutorialId: 'meta' },
  { key: 'google-business:credentials', wizardId: 'google-business', stepId: 'credentials', tutorialId: 'google' },
  { key: 'looker-studio:oauth', wizardId: 'looker-studio', stepId: 'oauth', tutorialId: 'google' },
  { key: 'youtube:credentials', wizardId: 'youtube', stepId: 'credentials', tutorialId: 'google' },
  { key: 'linkedin:credentials', wizardId: 'linkedin', stepId: 'credentials', tutorialId: 'linkedin' },
  { key: 'pinterest:credentials', wizardId: 'pinterest', stepId: 'credentials', tutorialId: 'pinterest' },
  { key: 'tiktok:credentials', wizardId: 'tiktok', stepId: 'credentials', tutorialId: 'tiktok' },
  { key: 'twitter:credentials', wizardId: 'twitter', stepId: 'credentials', tutorialId: 'twitter' },
  { key: 'crm-connectors:hubspot', wizardId: 'crm-connectors', stepId: 'hubspot', tutorialId: 'hubspot' },
  { key: 'crm-connectors:salesforce', wizardId: 'crm-connectors', stepId: 'salesforce', tutorialId: 'salesforce' },
];

/**
 * Windows selected for real capture. CW-128 started with a representative
 * subset; the owner mandate ("imágenes reales del sistema y control real con
 * navegación real") extended it to EVERY registered window. The capture
 * script still leaves a window 'pending' (with a warning + manifest note)
 * when the real page has no embedded tutorial panel or the wizard/route
 * does not exist — it never invents a capture.
 */
export const CAPTURE_NOW: string[] = [
  'general:notifications',
  'wordpress:credentials',
  'ai-writers:writesonic',
  'ai-writers:copyai',
  'ai-writers:rytr',
  'ai-writers:simplified',
  'byok:credenciales',
  'llm:apikey',
  'mcp:security',
  'onboarding:odoo',
  'automation:outbound',
  'ads-onboarding:oauth',
  'email:credentials',
  'email-channel:credentials',
  'grammar:primary',
  'seo:gsc',
  'research:apis',
  'plagiarism:copyleaks',
  'search-verification:token',
  'bluesky:credentials',
  'mastodon:credentials',
  'telegram:credentials',
  'reddit:app',
  'twitch:app',
  'brand:identity',
  'templates:intro',
  'modules:company-size',
  'prompts:intro',
  'ai-writers:manual',
  'home-agentico:activar',
  'general:home-agentico',
  'facebook:credentials',
  'instagram:credentials',
  'threads:credentials',
  'google-business:credentials',
  'looker-studio:oauth',
  'youtube:credentials',
  'linkedin:credentials',
  'pinterest:credentials',
  'tiktok:credentials',
  'twitter:credentials',
  'crm-connectors:hubspot',
  'crm-connectors:salesforce',
];

let manifestCache: TutorialShotsManifest | null | undefined;

/** Test/capture hook: invalidate the cached manifest after rewriting it. */
export function invalidateTutorialShotsManifest(): void {
  manifestCache = undefined;
}

/**
 * CW-130: migrate one legacy (pre-PARITY) entry `{png,pngMd5,htmlHash,
 * capturedAt}` to the shared shape. `shot_sha256` is recomputed from the PNG
 * on disk when possible so the migrated manifest keeps the content-hash
 * invariant (`sha256(file) === shot_sha256`).
 */
function migrateLegacyEntry(e: Record<string, unknown>): TutorialShotEntry {
  const shot = typeof e.shot === 'string' ? e.shot : typeof e.png === 'string' ? e.png : '';
  let shotSha256 = typeof e.shot_sha256 === 'string' ? e.shot_sha256 : '';
  if (!shotSha256 && shot && e.status === 'captured') {
    const abs = resolve(PANEL_ROOT, shot);
    if (existsSync(abs)) shotSha256 = tutorialShotFileSha256(abs);
  }
  return {
    key: String(e.key ?? ''),
    wizardId: String(e.wizardId ?? ''),
    stepId: String(e.stepId ?? ''),
    tutorialId: String(e.tutorialId ?? ''),
    status: e.status === 'captured' ? 'captured' : 'pending',
    shot,
    shot_sha256: shotSha256,
    src_hash: typeof e.src_hash === 'string' ? e.src_hash : typeof e.htmlHash === 'string' ? e.htmlHash : '',
    updated_ts: typeof e.updated_ts === 'string' ? e.updated_ts : typeof e.capturedAt === 'string' ? e.capturedAt : '',
    route: typeof e.route === 'string' ? e.route : '',
    ...(typeof e.note === 'string' && e.note ? { note: e.note } : {}),
    alt: typeof e.alt === 'string' ? e.alt : '',
  };
}

/**
 * CW-130: one-pass read-compat for manifests written before the PARITY shape.
 * If any entry still carries legacy field names, migrate in memory and
 * rewrite the file ONCE so subsequent loads see the new shape. Read-only or
 * unwritable files keep the in-memory migration (the panel still works).
 */
function migrateManifestIfNeeded(raw: Record<string, unknown>, path: string): TutorialShotsManifest {
  const entries = Array.isArray(raw.entries) ? (raw.entries as Record<string, unknown>[]) : [];
  const legacy = entries.some((e) => 'htmlHash' in e || 'pngMd5' in e || 'png' in e);
  if (!legacy) return raw as unknown as TutorialShotsManifest;
  const migrated: TutorialShotsManifest = {
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
    viewport: (raw.viewport as TutorialShotsManifest['viewport']) ?? { ...SHOT_VIEWPORT },
    entries: entries.map(migrateLegacyEntry),
  };
  try {
    writeFileSync(path, JSON.stringify(migrated, null, 2) + '\n');
  } catch {
    // Read-only fs: the in-memory migration is enough for this process.
  }
  return migrated;
}

/** Load the shots manifest from public/docs-shots/manifest.json (cached). */
export function loadTutorialShotsManifest(): TutorialShotsManifest | null {
  if (manifestCache !== undefined) return manifestCache;
  const path = resolve(PANEL_ROOT, SHOTS_MANIFEST_REL);
  if (!existsSync(path)) {
    manifestCache = null;
    return null;
  }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
    manifestCache = migrateManifestIfNeeded(raw, path);
  } catch {
    manifestCache = null;
  }
  return manifestCache;
}

/**
 * While capturing or hashing, the shot <img> must be omitted from the
 * rendered HTML — otherwise the manifest hash would change right after
 * capturing (the <img> appears only when the manifest knows the shot).
 *
 * The capture server is spawned with TUTORIAL_SHOTS_CAPTURE=1 so the nested
 * shot <img> (whose presence depends on the manifest's PREVIOUS state)
 * never leaks into the deterministic real capture either. Without this the
 * same window would render differently between two consecutive capture runs
 * (first run embeds the old PNG, second run the new one) and the content
 * hashes would never stabilize.
 */
let shotsDisabled = false;

export function setTutorialShotsDisabled(disabled: boolean): void {
  shotsDisabled = disabled;
}

export function tutorialShotsDisabled(): boolean {
  return shotsDisabled;
}

/**
 * Canonical md5 helper for shot HTML — the manifest's `src_hash`. With
 * real-navigation capture (CW-128 redesign) the hashed string is the REAL
 * page HTML served to the browser with volatile attributes stripped (CSP
 * nonces are random per request). Deterministic by content: no timestamps
 * or random ids inside the hashed HTML. The capture script and --check mode
 * MUST normalize with the same helper before hashing.
 */
export function tutorialShotHtmlHash(html: string): string {
  return createHash('md5').update(html).digest('hex');
}

/** sha256 of a file on disk — the manifest's `shot_sha256` for captured PNGs. */
export function tutorialShotFileSha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * HTML <img> fragment for the first captured window of a tutorial, or '' when
 * the tutorial has no capture yet (never breaks the panel render).
 */
export function tutorialShotImg(tutorialId: string): string {
  if (shotsDisabled || process.env.TUTORIAL_SHOTS_CAPTURE === '1') return '';
  const manifest = loadTutorialShotsManifest();
  if (!manifest) return '';
  const entry = manifest.entries.find((e) => e.tutorialId === tutorialId && e.status === 'captured');
  if (!entry || !entry.shot) return '';
  const file = entry.shot.split('/').pop() || '';
  return `
    <figure class="tutorial-shot">
      <img src="${SHOTS_PUBLIC_BASE}/${encodeURIComponent(file)}" alt="${entry.alt.replace(/"/g, '&quot;')}" loading="lazy" width="${SHOT_VIEWPORT.width}" height="${SHOT_VIEWPORT.height}">
      <figcaption>Ventana real de este paso del panel. La imagen se regenera automáticamente cuando la interfaz cambia (<code>bun run tutorial-shots:capture</code>).</figcaption>
    </figure>`;
}
