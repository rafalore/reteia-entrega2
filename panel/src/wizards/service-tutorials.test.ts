/**
 * service-tutorials.test.ts - Drift guard for the embedded service setup
 * tutorials (CW-126) and the internal usage guides (CW-127).
 *
 * Covers:
 *   - Every service tutorial exists, has steps (title + detail) and pitfalls.
 *   - Every env var a tutorial mentions exists in panel/.env.example.
 *   - Every tutorial points to a real guide file in the docs vault.
 *   - Every wizard step that asks for external service configuration renders
 *     its collapsible tutorial panel (guards against UI/source drift).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { SERVICE_TUTORIALS, serviceTutorialPanel } from './service-tutorials';
import { renderStepBody, type WizardStepContext } from '../wizard-framework';
import { blueskyWizard } from './bluesky';
import { mastodonWizard } from './mastodon';
import { telegramWizard } from './telegram';
import { redditWizard } from './reddit';
import { twitchWizard } from './twitch';
import { wordpressWizard } from './wordpress';
import { aiWritersWizard } from './ai-writers';
import { byokWizard } from './byok';
import { llmWizard } from './llm';
import { mcpWizard } from './mcp';
import { onboardingWizard } from './onboarding';
import { automationWizard } from './automation';
import { adsOnboardingWizard } from './ads-onboarding';
import { emailWizard } from './email';
import { emailChannelWizard } from './email-channel';
import { grammarWizard } from './grammar';
import { seoWizard } from './seo';
import { researchWizard } from './research';
import { plagiarismWizard } from './plagiarism';
import { searchVerificationWizard } from './search-verification';
import { generalWizard } from './general';
import { brandWizard } from './brand';
import { templatesWizard } from './templates';
import { modulesWizard } from './modules';
import { promptsWizard } from './prompts';
import { homeAgenticoWizard } from './home-agentico';
import { crmConnectorsWizard } from './crm-connectors';

const PANEL_ROOT = resolve(import.meta.dir, '../..');
const ENV_EXAMPLE = readFileSync(resolve(PANEL_ROOT, '.env.example'), 'utf-8');

const EXPECTED_TUTORIALS = [
  'slack', 'wordpress', 'writesonic', 'copyai', 'rytr', 'simplified', 'byok', 'llm',
  'mcp', 'odoo-mcp', 'automation-webhooks', 'ads-oauth', 'email-smtp', 'email-campaigns',
  'crm-generic', 'languagetool',
  'seo', 'research', 'copyleaks', 'search-verification', 'bluesky', 'mastodon',
  'telegram', 'reddit', 'twitch',
  // CW-127: usage guides for the internal wizards (no external credentials).
  'brand', 'templates', 'modules', 'prompts', 'ai-writers-manual',
  // CW-129: the client-onboarding wizard itself embeds its own usage guide.
  'onboarding',
  // CW-138 (H5): agentic home wizard (and the general first-run opt-in step).
  'home-agentico',
] as const;

/** Wizard step ids that must embed each service tutorial panel (CW-126). */
const WIZARD_EMBEDS: Array<{ wizardId: string; stepId: string; tutorialId: string; wizard: { id: string; steps: Array<{ id: string }> } }> = [
  { wizardId: 'bluesky', stepId: 'credentials', tutorialId: 'bluesky', wizard: blueskyWizard },
  { wizardId: 'mastodon', stepId: 'credentials', tutorialId: 'mastodon', wizard: mastodonWizard },
  { wizardId: 'telegram', stepId: 'credentials', tutorialId: 'telegram', wizard: telegramWizard },
  { wizardId: 'reddit', stepId: 'app', tutorialId: 'reddit', wizard: redditWizard },
  { wizardId: 'twitch', stepId: 'app', tutorialId: 'twitch', wizard: twitchWizard },
  { wizardId: 'wordpress', stepId: 'credentials', tutorialId: 'wordpress', wizard: wordpressWizard },
  { wizardId: 'ai-writers', stepId: 'writesonic', tutorialId: 'writesonic', wizard: aiWritersWizard },
  { wizardId: 'ai-writers', stepId: 'copyai', tutorialId: 'copyai', wizard: aiWritersWizard },
  { wizardId: 'ai-writers', stepId: 'rytr', tutorialId: 'rytr', wizard: aiWritersWizard },
  { wizardId: 'ai-writers', stepId: 'simplified', tutorialId: 'simplified', wizard: aiWritersWizard },
  { wizardId: 'byok', stepId: 'credenciales', tutorialId: 'byok', wizard: byokWizard },
  { wizardId: 'llm', stepId: 'apikey', tutorialId: 'llm', wizard: llmWizard },
  { wizardId: 'mcp', stepId: 'security', tutorialId: 'mcp', wizard: mcpWizard },
  { wizardId: 'onboarding', stepId: 'odoo', tutorialId: 'odoo-mcp', wizard: onboardingWizard },
  { wizardId: 'onboarding', stepId: 'datos', tutorialId: 'onboarding', wizard: onboardingWizard },
  { wizardId: 'automation', stepId: 'outbound', tutorialId: 'automation-webhooks', wizard: automationWizard },
  // With no platform selected the oauth step renders the tutorial plus an early
  // warning box, without touching the ads database.
  { wizardId: 'ads-onboarding', stepId: 'oauth', tutorialId: 'ads-oauth', wizard: adsOnboardingWizard },
  { wizardId: 'email', stepId: 'credentials', tutorialId: 'email-smtp', wizard: emailWizard },
  // Canal 2 (campañas/marketing) embebe su propia guía, no la del Canal 1.
  { wizardId: 'email-channel', stepId: 'credentials', tutorialId: 'email-campaigns', wizard: emailChannelWizard },
  { wizardId: 'crm-connectors', stepId: 'customcrm', tutorialId: 'crm-generic', wizard: crmConnectorsWizard },
  { wizardId: 'grammar', stepId: 'primary', tutorialId: 'languagetool', wizard: grammarWizard },
  { wizardId: 'seo', stepId: 'gsc', tutorialId: 'seo', wizard: seoWizard },
  { wizardId: 'research', stepId: 'apis', tutorialId: 'research', wizard: researchWizard },
  { wizardId: 'plagiarism', stepId: 'copyleaks', tutorialId: 'copyleaks', wizard: plagiarismWizard },
  { wizardId: 'search-verification', stepId: 'token', tutorialId: 'search-verification', wizard: searchVerificationWizard },
  { wizardId: 'general', stepId: 'notifications', tutorialId: 'slack', wizard: generalWizard },
  // CW-127: internal feature wizards embed a usage guide (same collapsible panel).
  { wizardId: 'brand', stepId: 'identity', tutorialId: 'brand', wizard: brandWizard },
  { wizardId: 'templates', stepId: 'intro', tutorialId: 'templates', wizard: templatesWizard },
  { wizardId: 'modules', stepId: 'company-size', tutorialId: 'modules', wizard: modulesWizard },
  { wizardId: 'prompts', stepId: 'intro', tutorialId: 'prompts', wizard: promptsWizard },
  { wizardId: 'ai-writers', stepId: 'manual', tutorialId: 'ai-writers-manual', wizard: aiWritersWizard },
  // CW-138 (H5): agentic home guide embeds in its own wizard and in the
  // general first-run opt-in step.
  { wizardId: 'home-agentico', stepId: 'activar', tutorialId: 'home-agentico', wizard: homeAgenticoWizard },
  { wizardId: 'general', stepId: 'home-agentico', tutorialId: 'home-agentico', wizard: generalWizard },
];

function renderWizardStep(wizard: (typeof WIZARD_EMBEDS)[number]['wizard'], stepId: string): string {
  const stepIndex = wizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: wizard.id,
    stepIndex,
    totalSteps: wizard.steps.length,
    data: {},
    panelUrl: 'http://localhost:4322',
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return renderStepBody((wizard.steps[stepIndex] as any), ctx);
}

describe('service tutorials source of truth', () => {
  it('defines all expected service tutorials', () => {
    expect(Object.keys(SERVICE_TUTORIALS).sort()).toEqual([...EXPECTED_TUTORIALS].sort());
  });

  it('each tutorial has steps with title and detail, plus pitfalls', () => {
    for (const t of Object.values(SERVICE_TUTORIALS)) {
      expect(t.steps.length, `${t.id}: needs at least 3 steps`).toBeGreaterThanOrEqual(3);
      for (const s of t.steps) {
        expect(s.title.trim().length, `${t.id}: step title`).toBeGreaterThan(0);
        expect(s.detail.trim().length, `${t.id}: step "${s.title}" detail`).toBeGreaterThan(0);
      }
      expect(t.pitfalls.length, `${t.id}: pitfalls`).toBeGreaterThan(0);
      expect(t.summary.trim().length, `${t.id}: summary`).toBeGreaterThan(0);
      // Services without their own portal (odoo-mcp, ads-oauth) leave the
      // official link empty; every other tutorial must link an https URL.
      if (t.officialUrl) {
        expect(t.officialUrl.startsWith('https://'), `${t.id}: official url`).toBe(true);
        expect(t.officialLabel.trim().length, `${t.id}: official label`).toBeGreaterThan(0);
      }
    }
  });

  it('every env var mentioned exists in .env.example', () => {
    for (const t of Object.values(SERVICE_TUTORIALS)) {
      for (const v of t.envVars) {
        expect(new RegExp(`^${v}=`, 'm').test(ENV_EXAMPLE), `${t.id}: ${v} missing in .env.example`).toBe(true);
      }
    }
  });

  it('every tutorial points to an existing guide in the docs vault', () => {
    for (const t of Object.values(SERVICE_TUTORIALS)) {
      expect(existsSync(resolve(PANEL_ROOT, t.docPath)), `${t.id}: ${t.docPath} not found`).toBe(true);
    }
  });

  it('the rendered panel includes steps, pitfalls and the doc link', () => {
    const html = serviceTutorialPanel('slack');
    expect(html).toContain('credential-tutorial');
    expect(html).toContain('data-tutorial="slack"');
    expect(html).toContain('/admin/docs/guides/SLACK_NOTIFICATIONS.md');
    // Tutorials without an official portal skip the external link gracefully.
    expect(serviceTutorialPanel('odoo-mcp')).not.toContain('class="official-link"');
    expect(serviceTutorialPanel('slack')).toContain('class="official-link"');
    expect(serviceTutorialPanel('unknown-id')).toBe('');
  });
});

describe('service wizards embed their tutorial panel', () => {
  for (const embed of WIZARD_EMBEDS) {
    it(`${embed.wizardId} / ${embed.stepId} renders the ${embed.tutorialId} tutorial`, () => {
      const html = renderWizardStep(embed.wizard, embed.stepId);
      expect(html).toContain('credential-tutorial');
      expect(html).toContain(`data-tutorial="${embed.tutorialId}"`);
    });
  }
});
