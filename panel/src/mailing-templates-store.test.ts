/**
 * mailing-templates-store.test.ts - Tests for the mailing templates store
 * (CW-190 fase 2a).
 *
 * Covers:
 *   - CRUD completo sobre una DB SQLite en memoria (create, get, list, update,
 *     delete), con tags como JSON round-trip.
 *   - Fail-closed multi-tenant: get/update/delete de un id de OTRO tenant se
 *     comporta como inexistente y nunca cruza datos entre tenants.
 *   - Validación: nombre y HTML obligatorios.
 *   - pushTemplateToEnvialoSimple con el creador de EnvíoSimple mockeado via
 *     __setTemplateCreatorForTest: éxito persiste esmsv_template_id, fallo
 *     del provider deja la fila local intacta, api key vacía rechazada.
 *
 * No toca la API real de EnvíoSimple ni database/panel.db (DB en memoria).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
  listMailingTemplates,
  getMailingTemplate,
  saveMailingTemplate,
  deleteMailingTemplate,
  pushTemplateToEnvialoSimple,
  __setTemplateCreatorForTest,
} from './mailing-templates-store';

function memDb(): Database {
  return new Database(':memory:');
}

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';

const SAMPLE_HTML = '<!DOCTYPE html><html><body><p>Hola</p></body></html>';

function seedTemplate(database: Database, tenantId = TENANT_A, name = 'Plantilla A') {
  return saveMailingTemplate(
    tenantId,
    { name, subject: 'Asunto', previewText: 'Preview', html: SAMPLE_HTML, tags: ['lanzamiento', 'pymes'] },
    undefined,
    database
  )!;
}

describe('mailing-templates-store: CRUD', () => {
  let mem: Database;

  beforeEach(() => {
    mem = memDb();
  });

  it('crea una plantilla con tags como array', () => {
    const template = seedTemplate(mem);
    expect(template.id).toBeGreaterThan(0);
    expect(template.tenant_id).toBe(TENANT_A);
    expect(template.name).toBe('Plantilla A');
    expect(template.subject).toBe('Asunto');
    expect(template.preview_text).toBe('Preview');
    expect(template.html).toBe(SAMPLE_HTML);
    expect(template.tags).toEqual(['lanzamiento', 'pymes']);
    expect(template.esmsv_template_id).toBeNull();
    expect(template.created_at).toBeTruthy();
    expect(template.updated_at).toBeTruthy();
  });

  it('get devuelve la plantilla por id + tenant', () => {
    const created = seedTemplate(mem);
    const fetched = getMailingTemplate(created.id, TENANT_A, mem);
    expect(fetched).not.toBeNull();
    expect(fetched!.name).toBe('Plantilla A');
  });

  it('get devuelve null para un id inexistente', () => {
    expect(getMailingTemplate(9999, TENANT_A, mem)).toBeNull();
  });

  it('list solo devuelve plantillas del tenant pedido', () => {
    seedTemplate(mem, TENANT_A, 'A1');
    seedTemplate(mem, TENANT_A, 'A2');
    seedTemplate(mem, TENANT_B, 'B1');
    const listA = listMailingTemplates(TENANT_A, mem);
    expect(listA.map((t) => t.name).sort()).toEqual(['A1', 'A2']);
    const listB = listMailingTemplates(TENANT_B, mem);
    expect(listB.map((t) => t.name)).toEqual(['B1']);
  });

  it('update modifica la plantilla propia y preserva el tenant', () => {
    const created = seedTemplate(mem);
    const updated = saveMailingTemplate(
      TENANT_A,
      { name: 'Plantilla A v2', subject: 'Nuevo asunto', html: '<p>Nuevo</p>', tags: ['novedad'] },
      created.id,
      mem
    );
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('Plantilla A v2');
    expect(updated!.subject).toBe('Nuevo asunto');
    expect(updated!.html).toBe('<p>Nuevo</p>');
    expect(updated!.tags).toEqual(['novedad']);
    expect(updated!.tenant_id).toBe(TENANT_A);
  });

  it('update con tags undefined guarda array vacío', () => {
    const created = seedTemplate(mem);
    const updated = saveMailingTemplate(TENANT_A, { name: 'X', html: '<p>X</p>' }, created.id, mem);
    expect(updated!.tags).toEqual([]);
  });

  it('delete borra la plantilla propia y devuelve true', () => {
    const created = seedTemplate(mem);
    expect(deleteMailingTemplate(created.id, TENANT_A, mem)).toBe(true);
    expect(getMailingTemplate(created.id, TENANT_A, mem)).toBeNull();
  });

  it('delete de un id inexistente devuelve false', () => {
    expect(deleteMailingTemplate(4242, TENANT_A, mem)).toBe(false);
  });

  it('validación: nombre vacío lanza error', () => {
    expect(() => saveMailingTemplate(TENANT_A, { name: '  ', html: SAMPLE_HTML }, undefined, mem))
      .toThrow('nombre');
  });

  it('validación: HTML vacío lanza error', () => {
    expect(() => saveMailingTemplate(TENANT_A, { name: 'X', html: ' ' }, undefined, mem))
      .toThrow('HTML');
  });
});

describe('mailing-templates-store: aislamiento multi-tenant (fail-closed)', () => {
  let mem: Database;

  beforeEach(() => {
    mem = memDb();
  });

  it('un tenant NUNCA lee la plantilla de otro tenant', () => {
    const created = seedTemplate(mem, TENANT_A);
    expect(getMailingTemplate(created.id, TENANT_B, mem)).toBeNull();
    expect(listMailingTemplates(TENANT_B, mem)).toEqual([]);
  });

  it('update del id de otro tenant devuelve null y NO modifica la fila', () => {
    const created = seedTemplate(mem, TENANT_A);
    const result = saveMailingTemplate(
      TENANT_B,
      { name: 'Hackeada', html: '<p>evil</p>' },
      created.id,
      mem
    );
    expect(result).toBeNull();
    const original = getMailingTemplate(created.id, TENANT_A, mem)!;
    expect(original.name).toBe('Plantilla A');
    expect(original.html).toBe(SAMPLE_HTML);
  });

  it('delete del id de otro tenant devuelve false y NO borra la fila', () => {
    const created = seedTemplate(mem, TENANT_A);
    expect(deleteMailingTemplate(created.id, TENANT_B, mem)).toBe(false);
    expect(getMailingTemplate(created.id, TENANT_A, mem)).not.toBeNull();
  });
});

describe('mailing-templates-store: pushTemplateToEnvialoSimple', () => {
  let mem: Database;

  beforeEach(() => {
    mem = memDb();
  });

  afterEach(() => {
    __setTemplateCreatorForTest();
  });

  it('éxito: crea el template remoto y persiste esmsv_template_id', async () => {
    const created = seedTemplate(mem);
    let seenApiKey = '';
    let seenInput: any = null;
    __setTemplateCreatorForTest(async (apiKey: string, input: any) => {
      seenApiKey = apiKey;
      seenInput = input;
      return { success: true, id: 77123 };
    });

    const result = await pushTemplateToEnvialoSimple(TENANT_A, created.id, 'key-123', mem);
    expect(result.success).toBe(true);
    expect(result.esmsvTemplateId).toBe(77123);
    expect(seenApiKey).toBe('key-123');
    expect(seenInput.name).toBe('Plantilla A');
    expect(seenInput.content).toBe(SAMPLE_HTML);
    expect(seenInput.tags).toEqual(['lanzamiento', 'pymes']);

    const stored = getMailingTemplate(created.id, TENANT_A, mem)!;
    expect(stored.esmsv_template_id).toBe(77123);
  });

  it('fallo del provider: devuelve error y deja esmsv_template_id en null', async () => {
    const created = seedTemplate(mem);
    __setTemplateCreatorForTest(async () => ({ success: false, error: 'HTTP 401: Unauthorized' }));

    const result = await pushTemplateToEnvialoSimple(TENANT_A, created.id, 'key-123', mem);
    expect(result.success).toBe(false);
    expect(result.error).toContain('401');
    expect(getMailingTemplate(created.id, TENANT_A, mem)!.esmsv_template_id).toBeNull();
  });

  it('rechaza push cuando la plantilla no existe', async () => {
    const result = await pushTemplateToEnvialoSimple(TENANT_A, 9999, 'key-123', mem);
    expect(result.success).toBe(false);
    expect(result.error).toContain('no encontrada');
  });

  it('rechaza push de la plantilla de OTRO tenant (fail-closed)', async () => {
    const created = seedTemplate(mem, TENANT_A);
    let called = false;
    __setTemplateCreatorForTest(async () => { called = true; return { success: true, id: 1 }; });

    const result = await pushTemplateToEnvialoSimple(TENANT_B, created.id, 'key-123', mem);
    expect(result.success).toBe(false);
    expect(called).toBe(false);
  });

  it('rechaza push sin API key', async () => {
    const created = seedTemplate(mem);
    const result = await pushTemplateToEnvialoSimple(TENANT_A, created.id, '   ', mem);
    expect(result.success).toBe(false);
    expect(result.error).toContain('API key');
  });
});
