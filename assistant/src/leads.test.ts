/**
 * leads.test.ts - Lead parse (honeypot), persistence, and fail-open notification.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { config } from './config';
import { closeDb, getDb } from './db';
import { __setMailerForTest, buildLeadEmail, listLeads, notifyLead, parseLeadBody, saveLead } from './leads';

const TMP = `database/test-leads-${process.pid}.db`;

const VALID = {
  nombre: 'María Pérez',
  email: 'maria@empresa.com',
  telefono: '+54 9 11 5555 5555',
  empresa: 'Empresa SA',
  mensaje: 'Quiero un plan para mi oficina',
  motivo: 'Fibra empresarial',
  origen: 'assistant',
  url: 'http://localhost/ar/',
};

beforeAll(() => {
  (config as any).databasePath = TMP;
  getDb(TMP);
});

afterAll(() => {
  __setMailerForTest(null);
  closeDb();
  for (const suffix of ['', '-wal', '-shm']) {
    try { rmSync(TMP + suffix); } catch { /* already gone */ }
  }
});

describe('parseLeadBody', () => {
  test('accepts a complete lead', () => {
    const parsed = parseLeadBody(VALID);
    expect(parsed.ok).toBe(true);
    expect(parsed.data!.nombre).toBe('María Pérez');
    expect(parsed.data!.origen).toBe('assistant');
  });

  test('honeypot filled → silently accepted, empty data marker', () => {
    const parsed = parseLeadBody({ ...VALID, website: 'http://spam.bot' });
    expect(parsed.ok).toBe(true);
    expect(parsed.data!.nombre).toBe('');
  });

  test('missing nombre/email → 422', () => {
    expect(parseLeadBody({ email: 'a@b.com' }).ok).toBe(false);
    expect(parseLeadBody({ nombre: 'X' }).status).toBe(422);
  });

  test('invalid email → 422', () => {
    const parsed = parseLeadBody({ nombre: 'X', email: 'no-es-email' });
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain('email');
  });

  test('non-object body → 422', () => {
    expect(parseLeadBody(null).status).toBe(422);
    expect(parseLeadBody([1, 2]).status).toBe(422);
  });
});

describe('saveLead + listLeads', () => {
  test('persists and lists leads newest first', () => {
    const parsed = parseLeadBody(VALID);
    expect(parsed.ok).toBe(true);
    const id = saveLead(parsed.data!);
    expect(id).toBeGreaterThan(0);
    const leads = listLeads();
    expect(leads.length).toBe(1);
    expect(leads[0].email).toBe('maria@empresa.com');
    expect(leads[0].notified).toBe(0);
  });
});

describe('notifyLead', () => {
  test('empty recipients → notified false (alerts OFF by default)', async () => {
    (config as any).leadRecipients = [];
    const ok = await notifyLead({ ...VALID, telefono: VALID.telefono, empresa: VALID.empresa, mensaje: VALID.mensaje, motivo: VALID.motivo, url: VALID.url });
    expect(ok).toBe(false);
  });

  test('mailer receives the alert when recipients configured', async () => {
    (config as any).leadRecipients = ['ventas@comway.com.ar'];
    const sent: Array<{ to: string; subject: string; text: string }> = [];
    __setMailerForTest(async (mail) => {
      sent.push(mail);
      return true;
    });
    const ok = await notifyLead({ ...VALID, telefono: VALID.telefono, empresa: VALID.empresa, mensaje: VALID.mensaje, motivo: VALID.motivo, url: VALID.url });
    expect(ok).toBe(true);
    expect(sent.length).toBe(1);
    expect(sent[0].to).toBe('ventas@comway.com.ar');
    expect(sent[0].subject).toContain('María Pérez');
    expect(sent[0].text).toContain('Empresa SA');
    (config as any).leadRecipients = [];
  });

  test('mailer failure → fail-open false, never throws', async () => {
    (config as any).leadRecipients = ['ventas@comway.com.ar'];
    __setMailerForTest(async () => {
      throw new Error('smtp down');
    });
    const ok = await notifyLead({ ...VALID, telefono: VALID.telefono, empresa: VALID.empresa, mensaje: VALID.mensaje, motivo: VALID.motivo, url: VALID.url });
    expect(ok).toBe(false);
    (config as any).leadRecipients = [];
  });
});

describe('buildLeadEmail', () => {
  test('includes the key fields and the assistant signature', () => {
    const mail = buildLeadEmail({ ...VALID, telefono: VALID.telefono, empresa: VALID.empresa, mensaje: VALID.mensaje, motivo: VALID.motivo, url: VALID.url });
    expect(mail.subject).toContain('[Comway AI]');
    expect(mail.text).toContain('maria@empresa.com');
    expect(mail.text).toContain('CW-145');
  });
});
