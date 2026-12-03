/**
 * templates.test.ts - Unit tests for the content templates library
 *
 * Validates CRUD operations, filtering/searching, cloning, usage counting,
 * prompt rendering with variable substitution, and seeding of the default
 * template catalog used by the content generation pipeline.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { db } from './db';
import {
  createTemplate,
  getTemplateById,
  listTemplates,
  countTemplates,
  updateTemplate,
  deleteTemplate,
  cloneTemplate,
  incrementTemplateUsage,
  renderTemplatePrompt,
  seedDefaultTemplates,
} from './templates';

/**
 * Content templates library - Tests for template CRUD and rendering.
 */
describe('Content templates library', () => {
  /**
   * Clears the content_templates table before each test.
   */
  beforeEach(() => {
    db.exec('DELETE FROM content_templates');
  });

  /**
   * Verifies that createTemplate persists a template and getTemplateById retrieves it.
   */
  it('crea y recupera una plantilla', () => {
    const tpl = createTemplate({
      name: 'Test LinkedIn awareness',
      network: 'LinkedIn',
      industry: 'Tecnología',
      objective: 'awareness',
      tone: 'profesional',
      prompt_template: 'Post de {brand} sobre {topic}',
      variables_json: '{"brand":"Comway","topic":"IA"}',
    });
    expect(tpl.id).toBeGreaterThan(0);
    const fetched = getTemplateById(tpl.id);
    expect(fetched?.name).toBe('Test LinkedIn awareness');
    expect(fetched?.network).toBe('LinkedIn');
  });

  /**
   * Verifies that listTemplates filters by network and objective.
   */
  it('filtra plantillas por red y objetivo', () => {
    createTemplate({ name: 'A', network: 'LinkedIn', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'p' });
    createTemplate({ name: 'B', network: 'X', industry: 'General', objective: 'lead gen', tone: 'profesional', prompt_template: 'p' });
    createTemplate({ name: 'C', network: 'X', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'p' });
    expect(listTemplates({ network: 'X' }).length).toBe(2);
    expect(listTemplates({ network: 'X', objective: 'lead gen' }).length).toBe(1);
    expect(listTemplates({ network: 'LinkedIn' }).length).toBe(1);
  });

  /**
   * Verifies that listTemplates and countTemplates support text search by name.
   */
  it('busca por nombre', () => {
    createTemplate({ name: 'Oferta especial', network: 'Facebook', industry: 'Retail', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'p' });
    createTemplate({ name: 'Otra cosa', network: 'Facebook', industry: 'Retail', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'p' });
    expect(listTemplates({ q: 'Oferta' }).length).toBe(1);
    expect(countTemplates({ q: 'especial' })).toBe(1);
  });

  /**
   * Verifies that updateTemplate applies partial updates while preserving other fields.
   */
  it('actualiza una plantilla existente', () => {
    const tpl = createTemplate({ name: 'Original', network: 'LinkedIn', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'p' });
    const updated = updateTemplate(tpl.id, { name: 'Renombrada', tone: 'amigable' });
    expect(updated?.name).toBe('Renombrada');
    expect(updated?.tone).toBe('amigable');
    expect(updated?.network).toBe('LinkedIn');
  });

  /**
   * Verifies that deleteTemplate removes the row from the database.
   */
  it('elimina una plantilla', () => {
    const tpl = createTemplate({ name: 'Borrar', network: 'LinkedIn', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'p' });
    expect(deleteTemplate(tpl.id)).toBe(true);
    expect(getTemplateById(tpl.id)).toBeUndefined();
  });

  /**
   * Verifies that cloneTemplate creates a copy with a 'copia' suffix and a new ID.
   */
  it('clona una plantilla con sufijo (copia)', () => {
    const tpl = createTemplate({ name: 'Original', network: 'LinkedIn', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'p' });
    const cloned = cloneTemplate(tpl.id);
    expect(cloned).not.toBeUndefined();
    expect(cloned?.name).toContain('copia');
    expect(cloned?.network).toBe('LinkedIn');
    expect(cloned?.id).not.toBe(tpl.id);
  });

  /**
   * Verifies that incrementTemplateUsage bumps the usage_count field.
   */
  it('incrementa el contador de uso', () => {
    const tpl = createTemplate({ name: 'Usar', network: 'LinkedIn', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'p' });
    expect(incrementTemplateUsage(tpl.id)).toBe(true);
    expect(getTemplateById(tpl.id)?.usage_count).toBe(1);
    incrementTemplateUsage(tpl.id);
    expect(getTemplateById(tpl.id)?.usage_count).toBe(2);
  });

  /**
   * Verifies that renderTemplatePrompt substitutes variables from the stored JSON and runtime overrides.
   */
  it('renderiza el prompt reemplazando variables', () => {
    const tpl = createTemplate({
      name: 'Render',
      network: 'X',
      industry: 'General',
      objective: 'awareness',
      tone: 'profesional',
      prompt_template: 'Tweet de {brand} sobre {topic} para {audience}',
      variables_json: '{"brand":"Comway","topic":"5G"}',
    });
    const rendered = renderTemplatePrompt(tpl, { audience: 'IT managers' });
    expect(rendered).toBe('Tweet de Comway sobre 5G para IT managers');
  });

  /**
   * Verifies that seedDefaultTemplates inserts the default catalog into an empty table and is idempotent.
   */
  it('siembra 50+ plantillas por defecto en tabla vacía', () => {
    const inserted = seedDefaultTemplates();
    expect(inserted).toBeGreaterThanOrEqual(50);
    expect(countTemplates()).toBeGreaterThanOrEqual(50);
    // It should not insert again when templates already exist.
    expect(seedDefaultTemplates()).toBe(0);
  });
});
