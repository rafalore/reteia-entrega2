/**
 * credential-tutorials.test.ts - Drift guard for the embedded OAuth setup tutorials.
 *
 * Covers:
 *   - Every tutorial exists, has steps (title + detail) and pitfalls.
 *   - Every env var a tutorial mentions exists in panel/.env.example.
 *   - Every tutorial points to a real guide file in the docs vault.
 *   - Every connection wizard renders its collapsible tutorial panel, naming
 *     the wizard fields the user must fill (guards against UI/source drift).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { CREDENTIAL_TUTORIALS, credentialTutorialPanel } from './credential-tutorials';
import { renderStepBody, type WizardStepContext } from '../wizard-framework';
import { facebookWizard } from './facebook';
import { instagramWizard } from './instagram';
import { twitterWizard } from './twitter';
import { tiktokWizard } from './tiktok';
import { pinterestWizard } from './pinterest';
import { linkedinWizard } from './linkedin';
import { googleBusinessWizard } from './google-business';
import { lookerStudioWizard } from './looker-studio';
import { crmConnectorsWizard } from './crm-connectors';
import { threadsWizard } from './threads';
import { youtubeWizard } from './youtube';

const PANEL_ROOT = resolve(import.meta.dir, '../..');
const ENV_EXAMPLE = readFileSync(resolve(PANEL_ROOT, '.env.example'), 'utf-8');

const EXPECTED_TUTORIALS = [
  'meta', 'twitter', 'tiktok', 'pinterest', 'linkedin', 'google', 'hubspot', 'salesforce',
] as const;

/** Wizard step ids that must embed each tutorial panel. */
const WIZARD_EMBEDS: Array<{ wizardId: string; stepId: string; tutorialId: string; wizard: { id: string; steps: Array<{ id: string }> } }> = [
  { wizardId: 'facebook', stepId: 'credentials', tutorialId: 'meta', wizard: facebookWizard },
  { wizardId: 'instagram', stepId: 'credentials', tutorialId: 'meta', wizard: instagramWizard },
  { wizardId: 'twitter', stepId: 'credentials', tutorialId: 'twitter', wizard: twitterWizard },
  { wizardId: 'tiktok', stepId: 'credentials', tutorialId: 'tiktok', wizard: tiktokWizard },
  { wizardId: 'pinterest', stepId: 'credentials', tutorialId: 'pinterest', wizard: pinterestWizard },
  { wizardId: 'linkedin', stepId: 'credentials', tutorialId: 'linkedin', wizard: linkedinWizard },
  { wizardId: 'google-business', stepId: 'credentials', tutorialId: 'google', wizard: googleBusinessWizard },
  { wizardId: 'looker-studio', stepId: 'oauth', tutorialId: 'google', wizard: lookerStudioWizard },
  { wizardId: 'crm-connectors', stepId: 'hubspot', tutorialId: 'hubspot', wizard: crmConnectorsWizard },
  { wizardId: 'crm-connectors', stepId: 'salesforce', tutorialId: 'salesforce', wizard: crmConnectorsWizard },
  // CW-126: threads reuses the Meta tutorial (Threads API lives inside a Meta app).
  { wizardId: 'threads', stepId: 'credentials', tutorialId: 'meta', wizard: threadsWizard },
  { wizardId: 'youtube', stepId: 'credentials', tutorialId: 'google', wizard: youtubeWizard },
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

describe('credential tutorials source of truth', () => {
  it('defines all expected platform tutorials', () => {
    expect(Object.keys(CREDENTIAL_TUTORIALS).sort()).toEqual([...EXPECTED_TUTORIALS].sort());
  });

  it('each tutorial has steps with title and detail, plus pitfalls', () => {
    for (const t of Object.values(CREDENTIAL_TUTORIALS)) {
      expect(t.steps.length, `${t.id}: needs at least 3 steps`).toBeGreaterThanOrEqual(3);
      for (const s of t.steps) {
        expect(s.title.trim().length, `${t.id}: step title`).toBeGreaterThan(0);
        expect(s.detail.trim().length, `${t.id}: step "${s.title}" detail`).toBeGreaterThan(0);
      }
      expect(t.pitfalls.length, `${t.id}: pitfalls`).toBeGreaterThan(0);
      expect(t.officialUrl.startsWith('https://'), `${t.id}: official url`).toBe(true);
    }
  });

  it('every env var mentioned exists in .env.example', () => {
    for (const t of Object.values(CREDENTIAL_TUTORIALS)) {
      for (const v of t.envVars) {
        expect(new RegExp(`^${v}=`, 'm').test(ENV_EXAMPLE), `${t.id}: ${v} missing in .env.example`).toBe(true);
      }
    }
  });

  it('every tutorial points to an existing guide in the docs vault', () => {
    for (const t of Object.values(CREDENTIAL_TUTORIALS)) {
      expect(existsSync(resolve(PANEL_ROOT, t.docPath)), `${t.id}: ${t.docPath} not found`).toBe(true);
    }
  });

  it('google tutorial names the exact Business Profile API entries from the Cloud library', () => {
    // Google renamed the "Google Business Profile API": that name no longer exists
    // in the API library. The tutorial must name the current entries exactly.
    const t = CREDENTIAL_TUTORIALS.google;
    const all = t.steps.map((s) => s.detail).join(' ') + ' ' + t.pitfalls.join(' ');
    expect(all).toContain('My Business Account Management API');
    expect(all).toContain('My Business Business Information API');
    expect(all).toContain('Business Profile Performance API');
    expect(all).toContain('business.manage');
  });

  it('the rendered panel includes steps, pitfalls and the doc link', () => {
    const html = credentialTutorialPanel('meta');
    expect(html).toContain('credential-tutorial');
    expect(html).toContain('¿Cómo consigo estas credenciales?');
    expect(html).toContain('/admin/docs/guides/FACEBOOK_SETUP.md');
    expect(credentialTutorialPanel('unknown-id')).toBe('');
  });
});

describe('connection wizards embed their tutorial panel', () => {
  for (const embed of WIZARD_EMBEDS) {
    it(`${embed.wizardId} / ${embed.stepId} renders the ${embed.tutorialId} tutorial`, () => {
      const html = renderWizardStep(embed.wizard, embed.stepId);
      expect(html).toContain('credential-tutorial');
      expect(html).toContain(`data-tutorial="${embed.tutorialId}"`);
      // The tutorial must name a concrete wizard field so users know where to paste.
      const tutorial = CREDENTIAL_TUTORIALS[embed.tutorialId];
      const pasteTargets = tutorial.steps.filter((s) => s.pasteTo).map((s) => s.pasteTo as string);
      expect(pasteTargets.length).toBeGreaterThan(0);
    });
  }

  it('google-business wizard app step names the current API library entries', () => {
    const html = renderWizardStep(googleBusinessWizard, 'app');
    expect(html).toContain('My Business Account Management API');
    expect(html).toContain('My Business Business Information API');
    expect(html).toContain('Business Profile Performance API');
    expect(html).not.toContain('Habilitá la API <strong>Google Business Profile API</strong>');
  });
});
