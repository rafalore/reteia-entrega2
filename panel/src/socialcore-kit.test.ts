/**
 * socialcore-kit.test.ts - Test suite for Reteia launch-kit campaigns.
 *
 * Verifies campaign CRUD, cascade deletion of assets, network validation,
 * master prompt rendering, and LLM-driven generation of copy and assets.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { db } from './db';
import { createUser, deleteUser } from './auth';
import {
  createSocialcoreKitCampaign,
  getSocialcoreKitCampaignById,
  listSocialcoreKitCampaigns,
  deleteSocialcoreKitCampaign,
  createSocialcoreKitAsset,
  listSocialcoreKitAssetsByCampaign,
} from './db';
import { generateSocialcoreKitCampaign, isSocialcoreKitNetwork, getSocialcoreKitMasterPrompt } from './socialcore-kit';

/* Stub the LLM module so tests run deterministically without calling external providers. */
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: 'Contenido de prueba generado.' }),
  buildSystemPrompt: (content?: string) => content || 'Sistema de prueba.',
}));

/* Restore the real LLM module once all specs in this file finish. */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

/**
 * cleanupTables - Remove test rows from kit tables.
 *
 * Wipes socialcore_kit_assets and socialcore_kit_campaigns so each test
 * starts from a clean state. Silent if the tables do not yet exist.
 */
function cleanupTables() {
  try {
    db.exec('DELETE FROM socialcore_kit_assets');
    db.exec('DELETE FROM socialcore_kit_campaigns');
  } catch {
    // Tables may not exist if migrate has not run yet.
  }
}

/**
 * Reteia launch kit - Integration tests for the socialcore kit module.
 *
 * Covers campaign persistence, cascade deletion of assets, network
 * validation, master prompt rendering, and LLM-driven asset generation.
 */
describe('Reteia launch kit', () => {
  let userId: number;

  /**
   * beforeEach - Reset tables and ensure a test user exists.
   *
   * Cleans kit tables and reuses or creates the 'kit-test' admin user so
   * every spec has a valid createdBy value.
   */
  beforeEach(async () => {
    cleanupTables();
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get('kit-test') as { id: number } | undefined;
    if (existing) {
      userId = existing.id;
    } else {
      const user = await createUser('kit-test', 'TestPass123!', 'admin');
      userId = user.id;
    }
  });

  /**
   * afterEach - Clean kit tables and remove the test user.
   *
   * Keeps the database tidy after each spec. Failures to delete the user
   * are ignored because it may already be gone.
   */
  afterEach(() => {
    cleanupTables();
    try {
      const user = db.prepare('SELECT id FROM users WHERE username = ?').get('kit-test') as { id: number } | undefined;
      if (user) deleteUser(user.id);
    } catch {
      // Ignore; user may have been removed already.
    }
  });

  /**
   * crea y recupera una campaña de kit - Verify campaign creation and retrieval.
   */
  it('crea y recupera una campaña de kit', () => {
    const campaign = createSocialcoreKitCampaign({
      theme: 'Lanzamiento Reteia',
      networks: ['linkedin', 'twitter'],
      createdBy: userId,
    });

    expect(campaign.id).toBeGreaterThan(0);
    expect(campaign.theme).toBe('Lanzamiento Reteia');

    const fetched = getSocialcoreKitCampaignById(campaign.id);
    expect(fetched).not.toBeUndefined();
    expect(fetched?.status).toBe('draft');

    const all = listSocialcoreKitCampaigns();
    expect(all.some(c => c.id === campaign.id)).toBe(true);
  });

  /**
   * elimina una campaña y sus assets en cascada - Verify cascade deletion.
   */
  it('elimina una campaña y sus assets en cascada', () => {
    const campaign = createSocialcoreKitCampaign({ theme: 'Test', networks: ['linkedin'], createdBy: userId });
    createSocialcoreKitAsset({ campaignId: campaign.id, network: 'linkedin', assetType: 'copy', content: 'Copy' });

    deleteSocialcoreKitCampaign(campaign.id);

    expect(getSocialcoreKitCampaignById(campaign.id)).toBeUndefined();
    expect(listSocialcoreKitAssetsByCampaign(campaign.id)).toHaveLength(0);
  });

  /**
   * valida nombres de red - Confirm supported network detection.
   */
  it('valida nombres de red', () => {
    expect(isSocialcoreKitNetwork('linkedin')).toBe(true);
    expect(isSocialcoreKitNetwork('twitter')).toBe(true);
    expect(isSocialcoreKitNetwork('unknown')).toBe(false);
  });

  /**
   * devuelve el master prompt con variables de marca - Ensure prompt includes brand placeholders.
   *
   * White-label (CW-103): el seed ya no hardcodea "Reteia"; las variables de
   * marca se resuelven desde brand_settings. Seteamos la marca a "Reteia" para
   * el assert y restauramos el default al terminar.
   */
  it('devuelve el master prompt con variables de marca', () => {
    const { setBrandSetting, invalidateBrandCache } = require('./brand');
    setBrandSetting('company_name', 'Reteia');
    setBrandSetting('website_name', 'Reteia');
    invalidateBrandCache();
    try {
      const prompt = getSocialcoreKitMasterPrompt();
      expect(prompt.length).toBeGreaterThan(0);
      expect(prompt).toContain('Reteia');
      expect(prompt).not.toContain('{{company_name}}');
    } finally {
      setBrandSetting('company_name', 'Mi Empresa');
      setBrandSetting('website_name', 'Mi Empresa');
      invalidateBrandCache();
    }
  });

  /**
   * genera un kit completo con copy y assets (sin imagen) - Validate LLM generation.
   *
   * Uses the stubbed LLM module and requests only non-image asset types so
   * the test stays deterministic and fast.
   */
  it('genera un kit completo con copy y assets (sin imagen)', async () => {
    const result = await generateSocialcoreKitCampaign({
      theme: 'Reteia para agencias',
      networks: ['linkedin'],
      assetTypes: ['copy', 'hashtags', 'cta'],
      userId,
    });

    expect(result.success).toBe(true);
    expect(result.campaign).not.toBeUndefined();
    expect(result.campaign?.status).toBe('completed');
    expect(result.assets?.length).toBeGreaterThanOrEqual(3);

    const copyAssets = result.assets?.filter(a => a.asset_type === 'copy');
    expect(copyAssets?.length).toBe(1);
    expect(copyAssets?.[0].content).toContain('Contenido de prueba');

    const imageAssets = result.assets?.filter(a => a.asset_type === 'image');
    expect(imageAssets?.length).toBe(0);
  });

  /**
   * rechaza entrada inválida - Validate error handling for empty input.
   */
  it('rechaza entrada inválida', async () => {
    const result = await generateSocialcoreKitCampaign({ theme: '', networks: [], assetTypes: [], userId });
    expect(result.success).toBe(false);
    expect(result.error).toContain('tema');
  });
});
