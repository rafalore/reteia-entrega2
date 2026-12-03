/*
 * llm-router-default.test.ts - is_default como desempate del router LLM y
 * cost_cap_usd mensual con acumulador en DB.
 *
 * Parte 1: con sort_order empatado, la config marcada is_default va primero;
 * un sort_order menor sigue ganando aunque otra config sea la default.
 *
 * Parte 2: el cost cap deja de ser solo intra-request: el router suma lo ya
 * gastado en el mes (tabla llm_cost_usage, clave UTC YYYY-MM) y salta al
 * fallback cuando el tope mensual se alcanzó; además, el éxito graba el
 * costo estimado en el acumulador mensual.
 *
 * Corre contra la DB default del panel con executor stubbeado (sin red),
 * mismo patrón que llm-router.test.ts / llm-guardrails-prompt.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db, getMonthlyLlmCost } from './db';

let routeAndGenerate: typeof import('./llm').routeAndGenerate;
let __setProviderExecutorForTest: typeof import('./llm').__setProviderExecutorForTest;

function insertConfig(name: string, sortOrder: number, isDefault: 0 | 1, costCap?: number) {
  db.prepare(`
    INSERT INTO llm_configs (provider, name, endpoint, api_key, model, is_active, is_default, sort_order, cost_cap_usd)
    VALUES ('openrouter', ?, 'https://openrouter.ai/api/v1', 'test-key', 'test-model', 1, ?, ?, ?)
  `).run(name, isDefault, sortOrder, costCap ?? null);
}

describe('LLM router: is_default y cost cap mensual', () => {
  beforeEach(async () => {
    db.exec('DELETE FROM llm_configs');
    db.exec('DELETE FROM llm_cost_usage');
    const mod = await import(`./llm?router-default=${Date.now()}`);
    routeAndGenerate = mod.routeAndGenerate;
    __setProviderExecutorForTest = mod.__setProviderExecutorForTest;
  });

  afterEach(() => {
    __setProviderExecutorForTest(undefined);
    db.exec('DELETE FROM llm_configs');
    db.exec('DELETE FROM llm_cost_usage');
  });

  it('con sort_order empatado, is_default gana el desempate', async () => {
    insertConfig('rd-test-a', 0, 0);
    insertConfig('rd-test-b', 0, 1);
    __setProviderExecutorForTest(async (provider) => ({ success: true, text: 'ok', model: provider.model }));
    const result = await routeAndGenerate({ prompt: 'hola', system: 'S' });
    expect(result.provider).toBe('rd-test-b');
  });

  it('un sort_order menor sigue ganando aunque otra config sea la default', async () => {
    insertConfig('rd-test-a', 0, 0);
    insertConfig('rd-test-b', 1, 1);
    __setProviderExecutorForTest(async (provider) => ({ success: true, text: 'ok', model: provider.model }));
    const result = await routeAndGenerate({ prompt: 'hola', system: 'S' });
    expect(result.provider).toBe('rd-test-a');
  });

  it('cost cap mensual alcanzado: salta al fallback sin llamar al proveedor capado', async () => {
    const monthKey = new Date().toISOString().slice(0, 7);
    insertConfig('rd-cap-test', 0, 1, 0.001);
    insertConfig('rd-fallback-test', 1, 0);
    // Mes ya agotado: el gasto previo alcanza el tope.
    db.prepare(`INSERT INTO llm_cost_usage (provider, month, cost_usd) VALUES ('rd-cap-test', ?, 0.001)`).run(monthKey);
    const called: string[] = [];
    __setProviderExecutorForTest(async (provider) => {
      called.push(provider.name);
      return { success: true, text: 'ok', model: provider.model };
    });
    const result = await routeAndGenerate({ prompt: 'hola', system: 'S' });
    expect(result.provider).toBe('rd-fallback-test');
    expect(result.fallback_count).toBe(1);
    expect(called).not.toContain('rd-cap-test');
  });

  it('el éxito graba el costo estimado en el acumulador mensual', async () => {
    const monthKey = new Date().toISOString().slice(0, 7);
    insertConfig('rd-rec-test', 0, 1);
    __setProviderExecutorForTest(async (provider) => ({ success: true, text: 'ok', model: provider.model }));
    const result = await routeAndGenerate({ prompt: 'hola', system: 'S' });
    expect(result.provider).toBe('rd-rec-test');
    expect(getMonthlyLlmCost('rd-rec-test', monthKey)).toBeGreaterThan(0);
  });
});
