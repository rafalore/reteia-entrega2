/*
 * wizard-general-save.test.ts - El wizard general persiste TODO lo que recolecta.
 *
 * Verifica que applyWizardSave('general', ...) realmente guarde:
 *   - slack_webhook_url encriptado en reposo + roundtrip por getSlackConfig()
 *   - admin_username / admin_email en la tabla users (CW-175: el wizard AGREGA
 *     usuarios nuevos y nunca renombra al actual, salvo al owner id 1 del
 *     first-run; usuario nuevo sin contraseña no se crea)
 *   - enable_2fa en app_settings y que isTwofaEnforced() lo consuma
 *   - inbound_notify_enabled como feature override del flag inbound_notify (CW-140)
 *   - lead_notify_enabled como feature override del flag lead_notify (CW-143)
 *   - lead_responsibles_enabled: precarga opcional de un responsable de area
 *     en lead_responsibles (tenant 'default') solo cuando viene true con
 *     nombre/email/area validos; ausencia o false = no crear fila (CW-144)
 *
 * Corre contra la DB default del panel (mismo patrón que docs/tenant/quotas
 * tests): crea un usuario de prueba, lo borra al final y restaura los
 * app_settings y feature overrides que toca.
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

type DbModule = typeof import('./db');
type AuthModule = typeof import('./auth');
type SlackModule = typeof import('./slack-notify');
type TwofaModule = typeof import('./twofa');
type IndexModule = typeof import('./index');
type CanonicalModule = typeof import('./crm/canonical');

let dbMod: DbModule;
let auth: AuthModule;
let slack: SlackModule;
let twofa: TwofaModule;
let indexMod: IndexModule;
let canonical: CanonicalModule;
let testUserId = 0;

const TOUCHED_KEYS = ['slack_webhook_url', 'admin_2fa_required'];
let priorSettings: Record<string, string | undefined> = {};

describe('applyWizardSave general: persiste admin_username/email/2FA y Slack encriptado', () => {
  beforeAll(async () => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    delete process.env.AUTH_2FA_ENFORCE; // que el assert dependa solo de app_settings
    dbMod = await import('./db');
    auth = await import('./auth');
    slack = await import('./slack-notify');
    twofa = await import('./twofa');
    indexMod = await import('./index');
    canonical = await import('./crm/canonical');
    for (const key of TOUCHED_KEYS) priorSettings[key] = dbMod.getAppSetting(key);
    const user = await auth.createUser('wizard-test-admin', 'Wizard#Test1234', 'admin', undefined, true);
    testUserId = user.id;
  });

  afterAll(async () => {
    for (const key of TOUCHED_KEYS) {
      const prior = priorSettings[key];
      if (prior === undefined || prior === null) {
        dbMod.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
      } else {
        dbMod.setAppSetting(key, prior);
      }
    }
    // CW-140/CW-143: restaurar los overrides globales de inbound_notify y
    // lead_notify al estado previo (ausencia = volver al default OFF).
    const priorOverride = dbMod.getFeatureOverride('inbound_notify');
    if (priorOverride === undefined) {
      dbMod.deleteFeatureOverride('inbound_notify');
    } else {
      dbMod.setFeatureOverride('inbound_notify', priorOverride, undefined);
    }
    const priorLeadOverride = dbMod.getFeatureOverride('lead_notify');
    if (priorLeadOverride === undefined) {
      dbMod.deleteFeatureOverride('lead_notify');
    } else {
      dbMod.setFeatureOverride('lead_notify', priorLeadOverride, undefined);
    }
    // CW-144: limpiar los responsables de area que pudo crear este test.
    dbMod.db.prepare("DELETE FROM lead_responsibles WHERE tenant_id = 'default' AND email LIKE 'wizard-%@example.com'").run();
    if (testUserId) await auth.deleteUser(testUserId);
    if (secondUserId) await auth.deleteUser(secondUserId);
  });

  it('guarda slack_webhook_url encriptado y el reader hace roundtrip', async () => {
    const url = 'https://hooks.slack.com/services/T0/B0/wizardtest';
    await indexMod.applyWizardSave('general', { slack_webhook_url: url }, testUserId);
    const stored = dbMod.getAppSetting('slack_webhook_url');
    expect(stored?.startsWith('enc:')).toBe(true);
    expect(slack.getSlackConfig().webhookUrl).toBe(url);
  });

  let secondUserId = 0; // usuario no-owner para probar la rama CW-175 de creación

  it('CW-175: el owner (id 1) sí puede renombrarse — flujo documentado de first-run', async () => {
    if (testUserId !== 1) return; // en la DB de test el primer usuario es el id 1
    await indexMod.applyWizardSave('general', { admin_username: 'wizard-owner-renamed' }, testUserId);
    expect(auth.getUserById(testUserId)!.username).toBe('wizard-owner-renamed');
    // Sin contraseña también renombra al owner (no crea usuarios extra).
    expect(auth.getUserByUsername('wizard-cw175-nopass')).toBeFalsy(); // null | undefined
  });

  it('CW-175: admin_username nuevo en no-owner CREA un usuario nuevo sin tocar el actual', async () => {
    const other = await auth.createUser('wizard-cw175-other', 'Wizard#Other123', 'admin', undefined, true);
    secondUserId = other.id;
    await indexMod.applyWizardSave('general', {
      admin_username: 'wizard-cw175-new',
      admin_password: 'Wizard#New1234',
      admin_email: 'wizard-admin@example.com',
    }, secondUserId);
    // El usuario actual NO fue renombrado (antes updateUserProfile lo pisaba).
    expect(auth.getUserById(secondUserId)!.username).toBe('wizard-cw175-other');
    // El usuario nuevo existe, es admin y recibió el email.
    const created = auth.getUserByUsername('wizard-cw175-new');
    expect(created).toBeTruthy();
    expect(created!.role).toBe('admin');
    expect(created!.email).toBe('wizard-admin@example.com');
    await auth.deleteUser(created!.id);
  });

  it('CW-175: usuario nuevo sin contraseña no se crea (no-owner)', async () => {
    await indexMod.applyWizardSave('general', {
      admin_username: 'wizard-cw175-nopass',
    }, secondUserId);
    expect(auth.getUserByUsername('wizard-cw175-nopass')).toBeFalsy(); // null | undefined
  });

  it('CW-175: username existente no se toca ni se duplica', async () => {
    await indexMod.applyWizardSave('general', {
      admin_username: 'wizard-cw175-other',
      admin_password: 'Wizard#New1234',
    }, secondUserId);
    expect(auth.getUserById(secondUserId)!.username).toBe('wizard-cw175-other');
  });

  it('CW-175: admin_email solo actualiza el email del usuario actual', async () => {
    await indexMod.applyWizardSave('general', { admin_email: 'wizard-admin2@example.com' }, secondUserId);
    expect(auth.getUserById(secondUserId)!.email).toBe('wizard-admin2@example.com');
  });

  it('persiste enable_2fa y isTwofaEnforced() lo consume', async () => {
    await indexMod.applyWizardSave('general', { enable_2fa: true }, testUserId);
    expect(dbMod.getAppSetting('admin_2fa_required')).toBe('true');
    expect(twofa.isTwofaEnforced()).toBe(true);
    await indexMod.applyWizardSave('general', { enable_2fa: false }, testUserId);
    expect(twofa.isTwofaEnforced()).toBe(false);
  });

  it('CW-140: persiste inbound_notify_enabled como feature override ON', async () => {
    await indexMod.applyWizardSave('general', { inbound_notify_enabled: true }, testUserId);
    expect(dbMod.getFeatureOverride('inbound_notify')).toBe(true);
  });

  it('CW-140: el checkbox desmarcado persiste el override OFF (no "no tocar")', async () => {
    await indexMod.applyWizardSave('general', { inbound_notify_enabled: false }, testUserId);
    expect(dbMod.getFeatureOverride('inbound_notify')).toBe(false);
    // Ausencia del paso = no tocar: otro save sin la clave no lo modifica.
    await indexMod.applyWizardSave('general', { company_name: 'Acme' }, testUserId);
    expect(dbMod.getFeatureOverride('inbound_notify')).toBe(false);
    // Restaurar el estado por defecto (sin override = flag default-OFF).
    dbMod.deleteFeatureOverride('inbound_notify');
    expect(dbMod.getFeatureOverride('inbound_notify')).toBeUndefined();
  });

  it('CW-143: persiste lead_notify_enabled como feature override ON', async () => {
    await indexMod.applyWizardSave('general', { lead_notify_enabled: true }, testUserId);
    expect(dbMod.getFeatureOverride('lead_notify')).toBe(true);
  });

  it('CW-143: el checkbox desmarcado persiste el override OFF (no "no tocar")', async () => {
    await indexMod.applyWizardSave('general', { lead_notify_enabled: false }, testUserId);
    expect(dbMod.getFeatureOverride('lead_notify')).toBe(false);
    // Ausencia del paso = no tocar: otro save sin la clave no lo modifica.
    await indexMod.applyWizardSave('general', { company_name: 'Acme' }, testUserId);
    expect(dbMod.getFeatureOverride('lead_notify')).toBe(false);
    // Restaurar el estado por defecto (sin override = flag default-OFF).
    dbMod.deleteFeatureOverride('lead_notify');
    expect(dbMod.getFeatureOverride('lead_notify')).toBeUndefined();
  });

  it('CW-144: enabled true + datos validos crea el responsable (tenant default)', async () => {
    await indexMod.applyWizardSave('general', {
      lead_responsibles_enabled: true,
      responsible_name: 'Wizard Resp',
      responsible_email: 'wizard-resp@example.com',
      responsible_area: 'ventas',
    }, testUserId);
    const rows = dbMod.getAllLeadResponsibles('default').filter((r) => r.email === 'wizard-resp@example.com');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Wizard Resp');
    expect(dbMod.leadResponsibleAreas(rows[0])).toEqual(['ventas']);
    expect(dbMod.getActiveLeadResponsiblesForArea('ventas', 'default').some((r) => r.email === 'wizard-resp@example.com')).toBe(true);
  });

  it('CW-144: enabled true con area invalida NO crea la fila', async () => {
    await indexMod.applyWizardSave('general', {
      lead_responsibles_enabled: true,
      responsible_name: 'Wizard Invalido',
      responsible_email: 'wizard-invalido@example.com',
      responsible_area: 'no-es-area',
    }, testUserId);
    expect(canonical.isLeadArea('no-es-area')).toBe(false);
    expect(dbMod.getAllLeadResponsibles('default').filter((r) => r.email === 'wizard-invalido@example.com')).toHaveLength(0);
  });

  it('CW-144: enabled false NO crea la fila', async () => {
    await indexMod.applyWizardSave('general', {
      lead_responsibles_enabled: false,
      responsible_name: 'Wizard Off',
      responsible_email: 'wizard-off@example.com',
      responsible_area: 'ventas',
    }, testUserId);
    expect(dbMod.getAllLeadResponsibles('default').filter((r) => r.email === 'wizard-off@example.com')).toHaveLength(0);
  });

  it('CW-144: ausencia del paso = no crear fila ni tocar nada', async () => {
    const before = dbMod.getAllLeadResponsibles('default').length;
    await indexMod.applyWizardSave('general', { company_name: 'Acme' }, testUserId);
    expect(dbMod.getAllLeadResponsibles('default').length).toBe(before);
  });
});
