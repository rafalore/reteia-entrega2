/*
 * apply-wizard-save-sync.test.ts - CW-169: los wizards prompts y llm aplican su guardado.
 *
 * Antes del fix, applyWizardSave() trataba 'prompts' y 'llm' como "informational":
 * los datos morían en wizard_progress y ningún consumidor los veía (todos leen
 * la tabla `prompts` vía getPromptByName() y llm_configs vía getActiveLlmConfigs()).
 *
 * Verifica que:
 *   - applyWizardSave('prompts', ...) sincroniza prompt_<id>_content a la tabla prompts
 *   - los pasos salteados (clave vacía/ausente) NO pisan el contenido existente
 *   - applyWizardSave('llm', ...) crea/actualiza la config del proveedor en llm_configs
 *
 * Corre contra la DB default del panel: hace backup y restore de las 6 filas de
 * prompts maestros y de la config de prueba (mismo patrón que wizard-render-data).
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

type DbModule = typeof import('./db');
type IndexModule = typeof import('./index');
type AuthModule = typeof import('./auth');

let dbMod: DbModule;
let indexMod: IndexModule;

let TEST_USER_ID = 0;
const MASTER_NAMES = ['system_master', 'community_master', 'image_master', 'image_edit_master', 'video_master', 'audio_master'] as const;
const TEST_PROVIDER = 'wizard-sync-test';
const PRIOR_PROMPTS: Array<Record<string, unknown>> = [];

describe('applyWizardSave: prompts y llm sincronizan su guardado (CW-169)', () => {
  beforeAll(async () => {
    dbMod = await import('./db');
    indexMod = await import('./index');
    const auth = await import('./auth');
    const user = await auth.createUser('wizard-sync-test', 'Wizard#Test1234', 'admin', undefined, true);
    TEST_USER_ID = user.id;
    for (const name of MASTER_NAMES) {
      const row = dbMod.db.prepare('SELECT * FROM prompts WHERE name = ?').get(name) as Record<string, unknown> | undefined;
      PRIOR_PROMPTS.push(row ? { ...row } : { __missing: true, name });
    }
    dbMod.db.prepare('DELETE FROM llm_configs WHERE provider = ?').run(TEST_PROVIDER);
  });

  afterAll(() => {
    for (const prior of PRIOR_PROMPTS) {
      const name = String(prior.name);
      if (prior.__missing) {
        dbMod.db.prepare('DELETE FROM prompts WHERE name = ?').run(name);
      } else {
        dbMod.db.prepare(
          'UPDATE prompts SET content = ?, category = ?, type = ?, is_default = ?, is_active = ?, quality_options = ? WHERE name = ?'
        ).run(
          ...([
            prior.content,
            prior.category,
            prior.type,
            prior.is_default,
            prior.is_active,
            prior.quality_options,
            name,
          ] as (string | number | null)[])
        );
      }
    }
    dbMod.db.prepare('DELETE FROM llm_configs WHERE provider = ?').run(TEST_PROVIDER);
    dbMod.db.prepare('DELETE FROM wizard_progress WHERE user_id = ?').run(TEST_USER_ID);
    dbMod.db.prepare('DELETE FROM users WHERE id = ?').run(TEST_USER_ID);
  });

  it('prompts: prompt_<id>_content llega a la tabla prompts', async () => {
    const marker = `TEST-SYNC-${Date.now()}`;
    await indexMod.applyWizardSave('prompts', { prompt_system_master_content: marker }, TEST_USER_ID);
    const stored = dbMod.getPromptByName('system_master');
    expect(stored?.content).toBe(marker);
    expect(stored?.is_active).toBe(1);
  });

  it('prompts: clave vacía o ausente no pisa el contenido existente', async () => {
    const marker = `TEST-SYNC-KEEP-${Date.now()}`;
    await indexMod.applyWizardSave('prompts', { prompt_system_master_content: marker }, TEST_USER_ID);
    await indexMod.applyWizardSave('prompts', { prompt_community_master_content: '' }, TEST_USER_ID);
    await indexMod.applyWizardSave('prompts', {}, TEST_USER_ID);
    expect(dbMod.getPromptByName('system_master')?.content).toBe(marker);
  });

  it('llm: crea la config del proveedor con endpoint, modelo y parámetros', async () => {
    await indexMod.applyWizardSave('llm', {
      provider: TEST_PROVIDER,
      name: 'Proveedor test',
      endpoint: 'http://localhost:9999/v1',
      model: 'modelo-test',
      api_key: 'sk-test',
      temperature: 0.5,
      max_tokens: 1000,
    }, TEST_USER_ID);
    const cfg = dbMod.getActiveLlmConfigs().find((c) => c.provider === TEST_PROVIDER);
    expect(cfg).toBeDefined();
    expect(cfg!.model).toBe('modelo-test');
    expect(cfg!.endpoint).toBe('http://localhost:9999/v1');
    expect(cfg!.temperature).toBe(0.5);
    expect(cfg!.max_tokens).toBe(1000);
    expect(cfg!.is_active).toBe(1);
  });

  it('llm: actualiza la config existente del mismo proveedor', async () => {
    await indexMod.applyWizardSave('llm', {
      provider: TEST_PROVIDER,
      endpoint: 'http://localhost:9999/v2',
      model: 'modelo-v2',
    }, TEST_USER_ID);
    const cfgs = dbMod.getActiveLlmConfigs().filter((c) => c.provider === TEST_PROVIDER);
    expect(cfgs.length).toBe(1); // update, no duplica
    expect(cfgs[0].model).toBe('modelo-v2');
  });

  it('llm: sin provider/endpoint/modelo no crea nada', async () => {
    await indexMod.applyWizardSave('llm', { provider: TEST_PROVIDER }, TEST_USER_ID);
    await indexMod.applyWizardSave('llm', { provider: TEST_PROVIDER, endpoint: 'http://x' }, TEST_USER_ID);
    const cfgs = dbMod.getActiveLlmConfigs().filter((c) => c.provider === TEST_PROVIDER);
    expect(cfgs.length).toBe(1); // sigue solo la del test anterior
  });
});
