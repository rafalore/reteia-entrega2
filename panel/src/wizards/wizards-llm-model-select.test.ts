/**
 * wizards-llm-model-select.test.ts - Select de modelos del wizard LLM (W4).
 *
 * Cubre: el paso 'endpoint' ya no renderiza el campo model como input libre,
 * sino un hidden input (valor por defecto del proveedor) + un select poblado
 * por fetch a /admin/settings/models, con opción "Ingresar a mano…" y fallback
 * a input libre si el listado falla. Sin opciones hardcodeadas en el HTML y
 * con el probe reducido a test de conexión.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';

import { llmWizard } from './llm';

const renderEndpoint = (data: Record<string, any>): string => {
  const step = llmWizard.steps.find(s => s.id === 'endpoint')!;
  return step.render!({
    wizardId: 'llm',
    stepIndex: 2,
    totalSteps: llmWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  } as any);
};

describe('Wizard LLM - select de modelos (W4)', () => {
  it('renderiza hidden input con el default del proveedor y select poblado por fetch', () => {
    const html = renderEndpoint({ provider: 'ollama' });
    // El valor real viaja en un hidden input (parseable por el POST del wizard).
    expect(html).toContain('name="model"');
    expect(html).toContain('comway-default');
    // Select con opción manual; la lista la trae /admin/settings/models.
    expect(html).toContain('data-role="model-select"');
    expect(html).toContain('__manual');
    expect(html).toContain('Ingresar a mano');
    expect(html).toContain('/admin/settings/models');
    // Input libre de respaldo (no se persiste: nombre con guion bajo).
    expect(html).toContain('data-role="model-manual"');
    expect(html).toContain('_model_manual');
  });

  it('respeta el modelo ya guardado en el progreso', () => {
    const html = renderEndpoint({ provider: 'ollama', model: 'mistral-custom' });
    expect(html).toContain('value="mistral-custom"');
  });

  it('no hardcodea opciones de modelos en el HTML', () => {
    const html = renderEndpoint({ provider: 'ollama' });
    // Aliases viejos/nuevos de otros proveedores no deben aparecer como options.
    expect(html).not.toContain('qwen3:8b');
    expect(html).not.toContain('gpt-4o-mini');
    expect(html).not.toContain('llama3-70b-8192');
  });

  it('el probe solo prueba conexión (ya no lista modelos)', () => {
    const html = renderEndpoint({ provider: 'ollama' });
    expect(html).toContain('/admin/settings/test-llm');
    expect(html).toContain('Probar conexión<');
    // El contenedor de modelos del probe viejo desapareció.
    expect(html).not.toContain('probe-models');
  });
});
