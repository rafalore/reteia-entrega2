/**
 * wizards-ai-writers.test.ts - Tests for the AI writer connectors wizard (CW-22).
 *
 * Covers:
 *   - The wizard is registered in allWizards / wizardById.
 *   - Step structure: intro, connector selection, one config step per API
 *     connector, manual connectors explanation, help.
 *   - The selection step exposes an ON/OFF checkbox per connector (all OFF
 *     by default) and the API steps capture encrypted-key fields.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { allWizards, wizardById } from './index';
import { aiWritersWizard } from './ai-writers';
import { renderStepBody } from '../wizard-framework';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

describe('Wizard de escritores IA (CW-22)', () => {
  it('está registrado en el índice de wizards', () => {
    expect(allWizards.map((w) => w.id)).toContain('ai-writers');
    expect(wizardById['ai-writers']).toBe(aiWritersWizard);
  });

  it('tiene los pasos esperados en orden', () => {
    expect(aiWritersWizard.steps.map((s) => s.id)).toEqual([
      'intro',
      'select',
      'writesonic',
      'copyai',
      'rytr',
      'simplified',
      'manual',
      'help',
    ]);
    // Help and the manual explanation are skippable; the rest is not.
    expect(aiWritersWizard.steps.find((s) => s.id === 'help')?.skippable).toBe(true);
    expect(aiWritersWizard.steps.find((s) => s.id === 'manual')?.skippable).toBe(true);
    expect(aiWritersWizard.steps.find((s) => s.id === 'select')?.skippable).toBeUndefined();
  });

  it('el paso de selección tiene un checkbox por conector, todos OFF por defecto', () => {
    const select = aiWritersWizard.steps.find((s) => s.id === 'select')!;
    const checkboxes = select.fields!.filter((f) => f.type === 'checkbox');
    expect(checkboxes.map((f) => f.name).sort()).toEqual([
      'anyword_enabled',
      'copyai_enabled',
      'growthbar_enabled',
      'paragraphai_enabled',
      'rytr_enabled',
      'simplified_enabled',
      'writesonic_enabled',
    ]);
    for (const cb of checkboxes) expect(cb.value).toBe(false);
  });

  it('los pasos API capturan API key y campos específicos por proveedor', () => {
    const byId = Object.fromEntries(aiWritersWizard.steps.map((s) => [s.id, s]));
    const renderApiStep = (stepId: string): string =>
      renderStepBody(byId[stepId], {
        wizardId: 'ai-writers',
        stepIndex: aiWritersWizard.steps.findIndex((s) => s.id === stepId),
        totalSteps: 8,
        data: {},
        panelUrl: 'http://localhost',
      });
    const expectedFields: Record<string, string[]> = {
      writesonic: ['writesonic_api_key', 'writesonic_content_type'],
      copyai: ['copyai_api_key', 'copyai_workflow_id'],
      rytr: ['rytr_api_key'],
      simplified: ['simplified_api_key', 'simplified_template'],
    };
    for (const [stepId, names] of Object.entries(expectedFields)) {
      const html = renderApiStep(stepId);
      for (const name of names) expect(html).toContain(`name="${name}"`);
      // API keys are password fields (never rendered as plain text).
      expect(html).toContain('field-type-password');
      // CW-126: the step embeds its setup tutorial panel.
      expect(html).toContain(`data-tutorial="${stepId}"`);
    }
    // Simplified template defaults to article-writer (selected option).
    const simplified = renderApiStep('simplified');
    expect(simplified).toContain('field-type-select');
    expect(simplified).toContain('value="article-writer" selected');
  });

  it('el paso manual documenta la limitación de GrowthBar/ParagraphAI/Anyword', () => {
    const manual = aiWritersWizard.steps.find((s) => s.id === 'manual')!;
    const html = renderStepBody(manual, {
      wizardId: 'ai-writers',
      stepIndex: 6,
      totalSteps: 8,
      data: {},
      panelUrl: 'http://localhost',
    });
    expect(html).toContain('GrowthBar');
    expect(html).toContain('ParagraphAI');
    expect(html).toContain('Anyword');
    expect(html).toContain('modo manual');
    expect(html).toContain('no expone');
  });

  it('el paso de ayuda linkea la documentación de escritores IA', () => {
    const help = aiWritersWizard.steps.find((s) => s.id === 'help')!;
    const html = renderStepBody(help, {
      wizardId: 'ai-writers',
      stepIndex: 7,
      totalSteps: 8,
      data: {},
      panelUrl: 'http://localhost',
    });
    expect(html).toContain('/admin/help/writesonic');
  });
});
