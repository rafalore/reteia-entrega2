/**
 * setup-checklist.test.ts - Checklist de configuración inicial.
 *
 * Corre computeSetupChecklist contra una DB ':memory:' con el schema mínimo,
 * así la detección se prueba en aislamiento del seed:
 *   - DB vacía → 0/7 hecho, percent 0, ningún ítem done.
 *   - Completar el mínimo por ítem → 7/7, percent 100.
 *   - Cada ítem se apaga/prende individualmente (regresión por tabla/clave).
 *   - Tabla ausente → ítem no hecho, sin tirar excepción.
 *   - WIZARD_CHECKLIST_ITEM cubre los wizards mapeados y no inventa redes.
 */
import { describe, it, expect } from 'bun:test';
import { Database } from 'bun:sqlite';
import { computeSetupChecklist, WIZARD_CHECKLIST_ITEM } from './setup-checklist';

function makeDb(): Database {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE brand_settings (key TEXT UNIQUE NOT NULL, value TEXT NOT NULL DEFAULT '');
    CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
    CREATE TABLE llm_configs (provider TEXT NOT NULL, model TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE tenant_llm_overrides (tenant_id TEXT PRIMARY KEY, model_default TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE linkedin_accounts (id INTEGER PRIMARY KEY);
    CREATE TABLE brand_knowledge_base (id INTEGER PRIMARY KEY, identity TEXT, audience TEXT, tone TEXT);
    CREATE TABLE prompt_versions (content TEXT NOT NULL DEFAULT '');
    CREATE TABLE knowledge_sources (id INTEGER PRIMARY KEY);
    CREATE TABLE wordpress_sites (id INTEGER PRIMARY KEY);
    CREATE TABLE websites (id INTEGER PRIMARY KEY);
  `);
  return database;
}

describe('computeSetupChecklist con DB vacía', () => {
  it('devuelve 7 ítems, ninguno hecho, percent 0', () => {
    const result = computeSetupChecklist('default', makeDb());
    expect(result.total).toBe(7);
    expect(result.done).toBe(0);
    expect(result.percent).toBe(0);
    expect(result.items.every((i) => !i.done)).toBe(true);
  });

  it('todos los ítems tienen href interno y helpQuery', () => {
    const result = computeSetupChecklist('default', makeDb());
    for (const item of result.items) {
      expect(item.href.startsWith('/admin')).toBe(true);
      expect(item.helpQuery.length).toBeGreaterThan(0);
    }
  });
});

describe('detección por ítem (tabla/clave real)', () => {
  it('empresa: brand_settings company_name no vacío', () => {
    const database = makeDb();
    database.prepare(`INSERT INTO brand_settings (key, value) VALUES ('company_name', '')`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'empresa')!.done).toBe(false);
    database.prepare(`UPDATE brand_settings SET value = 'Comway' WHERE key = 'company_name'`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'empresa')!.done).toBe(true);
  });

  it('marca: logo_path Y accent_color (getBrand tiene defaults; se mira la tabla)', () => {
    const database = makeDb();
    database.prepare(`INSERT INTO brand_settings (key, value) VALUES ('logo_path', '/uploads/logo.png')`).run();
    let item = computeSetupChecklist('default', database).items.find((i) => i.id === 'marca')!;
    expect(item.done).toBe(false); // falta accent_color
    database.prepare(`INSERT INTO brand_settings (key, value) VALUES ('accent_color', '#7C3AED')`).run();
    item = computeSetupChecklist('default', database).items.find((i) => i.id === 'marca')!;
    expect(item.done).toBe(true);
  });

  it('ia: llm_configs activo con modelo, o override del tenant habilitado', () => {
    const database = makeDb();
    database.prepare(`INSERT INTO llm_configs (provider, model, is_active) VALUES ('openai', '', 1)`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'ia')!.done).toBe(false);
    database.prepare(`UPDATE llm_configs SET model = 'gpt-4o'`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'ia')!.done).toBe(true);

    const db2 = makeDb();
    db2.prepare(`INSERT INTO tenant_llm_overrides (tenant_id, model_default, enabled) VALUES ('default', '', 1)`).run();
    expect(computeSetupChecklist('default', db2).items.find((i) => i.id === 'ia')!.done).toBe(false);
    db2.prepare(`UPDATE tenant_llm_overrides SET model_default = 'claude-sonnet-4'`).run();
    expect(computeSetupChecklist('default', db2).items.find((i) => i.id === 'ia')!.done).toBe(true);
  });

  it('redes: cuenta en cualquiera de las tablas sociales', () => {
    const database = makeDb();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'redes')!.done).toBe(false);
    database.prepare(`INSERT INTO linkedin_accounts (id) VALUES (1)`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'redes')!.done).toBe(true);
  });

  it('email: envialosimple_enabled=true Y api_key no vacía', () => {
    const database = makeDb();
    database.prepare(`INSERT INTO app_settings (key, value) VALUES ('envialosimple_enabled', 'true')`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'email')!.done).toBe(false);
    database.prepare(`INSERT INTO app_settings (key, value) VALUES ('envialosimple_api_key', 'abc123')`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'email')!.done).toBe(true);
  });

  it('conocimiento: knowledge base con texto, o prompt_versions, o knowledge_sources', () => {
    const database = makeDb();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'conocimiento')!.done).toBe(false);
    database.prepare(`INSERT INTO brand_knowledge_base (tone) VALUES ('cercano')`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'conocimiento')!.done).toBe(true);

    const db2 = makeDb();
    db2.prepare(`INSERT INTO prompt_versions (content) VALUES ('Sos el community manager...')`).run();
    expect(computeSetupChecklist('default', db2).items.find((i) => i.id === 'conocimiento')!.done).toBe(true);

    const db3 = makeDb();
    db3.prepare(`INSERT INTO knowledge_sources (id) VALUES (1)`).run();
    expect(computeSetupChecklist('default', db3).items.find((i) => i.id === 'conocimiento')!.done).toBe(true);
  });

  it('sitio: wordpress_sites o websites con filas', () => {
    const database = makeDb();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'sitio')!.done).toBe(false);
    database.prepare(`INSERT INTO websites (id) VALUES (1)`).run();
    expect(computeSetupChecklist('default', database).items.find((i) => i.id === 'sitio')!.done).toBe(true);
  });
});

describe('robustez', () => {
  it('tabla ausente → ítem no hecho sin excepción', () => {
    const database = new Database(':memory:'); // sin NINGUNA tabla
    const result = computeSetupChecklist('default', database);
    expect(result.done).toBe(0);
    expect(result.total).toBe(7);
  });

  it('completar todo da 100%', () => {
    const database = makeDb();
    database.prepare(`INSERT INTO brand_settings (key, value) VALUES ('company_name', 'Comway')`).run();
    database.prepare(`INSERT INTO brand_settings (key, value) VALUES ('logo_path', '/logo.png')`).run();
    database.prepare(`INSERT INTO brand_settings (key, value) VALUES ('accent_color', '#000')`).run();
    database.prepare(`INSERT INTO llm_configs (provider, model, is_active) VALUES ('openai', 'gpt-4o', 1)`).run();
    database.prepare(`INSERT INTO linkedin_accounts (id) VALUES (1)`).run();
    database.prepare(`INSERT INTO app_settings (key, value) VALUES ('envialosimple_enabled', 'true')`).run();
    database.prepare(`INSERT INTO app_settings (key, value) VALUES ('envialosimple_api_key', 'k')`).run();
    database.prepare(`INSERT INTO brand_knowledge_base (identity) VALUES ('PyME')`).run();
    database.prepare(`INSERT INTO wordpress_sites (id) VALUES (1)`).run();
    const result = computeSetupChecklist('default', database);
    expect(result.done).toBe(7);
    expect(result.percent).toBe(100);
  });
});

describe('WIZARD_CHECKLIST_ITEM', () => {
  it('mapea los wizards a ítems existentes del checklist', () => {
    const itemIds = new Set(['empresa', 'marca', 'ia', 'redes', 'email', 'conocimiento', 'sitio']);
    for (const [wizard, item] of Object.entries(WIZARD_CHECKLIST_ITEM)) {
      expect(itemIds.has(item)).toBe(true);
    }
    expect(WIZARD_CHECKLIST_ITEM['general']).toBe('empresa');
    expect(WIZARD_CHECKLIST_ITEM['llm']).toBe('ia');
  });

  it('los wizards de redes NO se mapean (ítem compartido)', () => {
    for (const wizard of ['linkedin', 'twitter', 'instagram', 'facebook']) {
      expect(WIZARD_CHECKLIST_ITEM[wizard]).toBeUndefined();
    }
  });
});
