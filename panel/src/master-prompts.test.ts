/**
 * master-prompts.test.ts - Test suite for image and video master prompts.
 *
 * Validates that master prompts render brand variables, that database-stored
 * active prompts take precedence, and that image generation helpers inject
 * master prompts with the correct social network format recommendations.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { invalidateBrandCache } from './brand';
import { db, createPrompt, deletePrompt } from './db';
import { getImageMasterPrompt, getVideoMasterPrompt } from './master-prompts';
import { buildImagePrompt, buildImagePromptFromUserPrompt } from './image-generation';

/**
 * mock.module - Stub the llm module to avoid real LLM calls during tests.
 *
 * Replaces buildSystemPrompt with a deterministic implementation so the
 * test suite remains fast and does not depend on external services.
 */
mock.module('./llm', () => ({
  buildSystemPrompt: (content?: string) => content ? `SYSTEM DOMAIN: ${content}` : 'SYSTEM MASTER',
}));

/**
 * afterAll - Restore the real llm module after all tests finish.
 */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

/**
 * master-prompts - Validate image and video master prompt rendering and integration.
 */
describe('master-prompts', () => {
  /**
   * beforeEach - Remove leftover test prompts from the database before each test.
   */
  beforeEach(() => {
    db.exec("DELETE FROM prompts WHERE name LIKE 'test_%'");
    // Default brand (other test files may leave a custom company name behind).
    db.exec("DELETE FROM brand_settings WHERE key IN ('company_name', 'company_data', 'website_name')");
    invalidateBrandCache();
  });

  /**
   * afterEach - Clean up test prompts from the database after each test.
   */
  afterEach(() => {
    db.exec("DELETE FROM prompts WHERE name LIKE 'test_%'");
  });

  /**
   * getImageMasterPrompt - Validate getImageMasterPrompt behavior.
   */
  describe('getImageMasterPrompt', () => {
    /**
     * devuelve contenido renderizado con variables de marca - Ensure the default image master prompt renders brand variables.
     */
    it('devuelve contenido renderizado con variables de marca', () => {
      const prompt = getImageMasterPrompt();
      expect(prompt).toContain('Mi Empresa');
      expect(prompt.length).toBeGreaterThan(0);
    });

    /**
     * prioriza el prompt activo de tipo image_master - Ensure an active database prompt overrides the default image master.
     */
    it('prioriza el prompt activo de tipo image_master', () => {
      createPrompt('test_image_master', 'MASTER custom de imagen para {{company_name}}.', false, 'image', 'image_master');
      const prompt = getImageMasterPrompt();
      expect(prompt).toContain('MASTER custom de imagen');
      expect(prompt).toContain('Mi Empresa');
    });
  });

  /**
   * getVideoMasterPrompt - Validate getVideoMasterPrompt behavior.
   */
  describe('getVideoMasterPrompt', () => {
    /**
     * devuelve contenido renderizado con variables de marca - Ensure the default video master prompt renders brand variables.
     */
    it('devuelve contenido renderizado con variables de marca', () => {
      const prompt = getVideoMasterPrompt();
      expect(prompt).toContain('Mi Empresa');
      expect(prompt.length).toBeGreaterThan(0);
    });

    /**
     * prioriza el prompt activo de tipo video_master - Ensure an active database prompt overrides the default video master.
     */
    it('prioriza el prompt activo de tipo video_master', () => {
      createPrompt('test_video_master', 'MASTER custom de video para {{company_name}}.', false, 'video', 'video_master');
      const prompt = getVideoMasterPrompt();
      expect(prompt).toContain('MASTER custom de video');
      expect(prompt).toContain('Mi Empresa');
    });
  });

  /**
   * integración en generación de imágenes - Validate master prompt integration in image generation helpers.
   */
  describe('integración en generación de imágenes', () => {
    /**
     * buildImagePrompt incluye el master prompt y la instrucción de formato de red - Ensure buildImagePrompt injects the master prompt and social network format.
     */
    it('buildImagePrompt incluye el master prompt y la instrucción de formato de red', () => {
      createPrompt('test_image_master', 'MASTER custom de imagen para {{company_name}}.', false, 'image', 'image_master');
      const prompt = buildImagePrompt('fibra óptica en data center', 'linkedin');
      expect(prompt).toContain('MASTER custom de imagen');
      expect(prompt).toContain('fibra óptica en data center');
      expect(prompt).toContain('Formato recomendado para linkedin');
      expect(prompt).toContain('1200x627');
    });

    /**
     * buildImagePromptFromUserPrompt incluye el master prompt y adapta al prompt del usuario - Ensure buildImagePromptFromUserPrompt injects the master prompt and adapts to the user prompt.
     */
    it('buildImagePromptFromUserPrompt incluye el master prompt y adapta al prompt del usuario', () => {
      createPrompt('test_image_master', 'MASTER custom de imagen.', false, 'image', 'image_master');
      const prompt = buildImagePromptFromUserPrompt('un técnico instalando antena', 'instagram');
      expect(prompt).toContain('MASTER custom de imagen');
      expect(prompt).toContain('un técnico instalando antena');
      expect(prompt).toContain('Formato recomendado para instagram');
      expect(prompt).toContain('1080x1080');
    });
  });
});
