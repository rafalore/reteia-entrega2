/*
 * wizard-render-data.test.ts - Los wizards ven los datos de marca reales al renderizar.
 *
 * CW-167: el paso "preview" del wizard brand mostraba "Tu empresa" en vez del
 * nombre real porque company_name se carga en el wizard "general" (y aterriza
 * en brand_settings), no en el progreso propio del wizard brand.
 *
 * Verifica que wizardRenderData():
 *   - herede company_name (y demás brand settings) cuando el wizard no lo tiene
 *   - deje ganar SIEMPRE al progreso guardado del wizard sobre el fallback
 *   - el render real del step "preview" de brand muestre el nombre de empresa
 *     configurado en brand_settings
 *
 * Corre contra la DB default del panel (mismo patrón que wizard-general-save):
 * guarda y restaura las brand_settings y el wizard_progress que toca.
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

type DbModule = typeof import('./db');
type BrandModule = typeof import('./brand');
type IndexModule = typeof import('./index');
type WizardsModule = typeof import('./wizards');
type AuthModule = typeof import('./auth');

let dbMod: DbModule;
let brand: BrandModule;
let indexMod: IndexModule;
let wizards: WizardsModule;
let auth: AuthModule;

let TEST_USER_ID = 0;
const TOUCHED_BRAND_KEYS = ['company_name', 'primary_color'];
const PRIOR: Record<string, string | null> = {};

describe('wizardRenderData: hereda brand settings sin pisar el progreso propio', () => {
  beforeAll(async () => {
    dbMod = await import('./db');
    brand = await import('./brand');
    indexMod = await import('./index');
    wizards = await import('./wizards');
    auth = await import('./auth');
    // wizard_progress tiene FK a users: hace falta un usuario real (mismo
    // patrón que wizard-general-save.test.ts).
    const user = await auth.createUser('wizard-render-data-test', 'Wizard#Test1234', 'admin', undefined, true);
    TEST_USER_ID = user.id;
    for (const key of TOUCHED_BRAND_KEYS) {
      const row = dbMod.db.prepare('SELECT value FROM brand_settings WHERE key = ?').get(key) as { value: string } | undefined;
      PRIOR[key] = row ? row.value : null;
    }
  });

  afterAll(() => {
    for (const key of TOUCHED_BRAND_KEYS) {
      const prior = PRIOR[key];
      if (prior === null) {
        dbMod.db.prepare('DELETE FROM brand_settings WHERE key = ?').run(key);
      } else {
        dbMod.db.prepare('UPDATE brand_settings SET value = ? WHERE key = ?').run(prior, key);
      }
    }
    dbMod.db.prepare('DELETE FROM wizard_progress WHERE user_id = ?').run(TEST_USER_ID);
    dbMod.db.prepare('DELETE FROM users WHERE id = ?').run(TEST_USER_ID);
    brand.invalidateBrandCache();
  });

  it('hereda company_name de brand_settings cuando el wizard no lo tiene', () => {
    brand.setBrandSetting('company_name', 'Comway SRL');
    dbMod.db.prepare('DELETE FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').run(TEST_USER_ID, 'brand');
    const data = indexMod.wizardRenderData(TEST_USER_ID, 'brand');
    expect(data.company_name).toBe('Comway SRL');
  });

  it('el progreso guardado del wizard pisa el fallback de brand', () => {
    // Wizard id propio del test: bun corre los `it` en paralelo y los otros
    // tests borran el progreso de 'brand'.
    brand.setBrandSetting('primary_color', '#111111');
    dbMod.saveWizardProgress(TEST_USER_ID, 'brand-own', 0, { primary_color: '#222222' }, false);
    const data = indexMod.wizardRenderData(TEST_USER_ID, 'brand-own');
    expect(data.primary_color).toBe('#222222');
  });

  it('el preview del wizard brand muestra la empresa real, no el placeholder', () => {
    brand.setBrandSetting('company_name', 'Comway SRL');
    brand.setBrandSetting('slogan', 'Conectamos lo que importa.');
    const wizard = wizards.wizardById['brand'];
    const previewStep = wizard.steps.find(s => s.id === 'preview')!;
    const data = indexMod.wizardRenderData(TEST_USER_ID, 'brand');
    const html = previewStep.render!({
      wizardId: 'brand',
      stepIndex: 2,
      totalSteps: wizard.steps.length,
      data,
      panelUrl: 'http://localhost:4322',
    });
    expect(html).toContain('Comway SRL');
    expect(html).not.toContain('Tu empresa');
  });
});
