/**
 * social-proof.test.ts - Tests for Reteia landing social-proof integration.
 *
 * Verifies the public case-study detail endpoint and the social-proof preview
 * helper used by the admin panel. Tests run against the same isolated test
 * database used by the rest of the panel suite.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';
import { db } from './db';
import { createCaseStudy, deleteCaseStudy, type CaseStudyInput } from './case-studies';
import { caseStudySocialProofPreview } from './views';
import { app } from './index';

/**
 * cleanCaseStudies - Remove test case-study rows from the database.
 */
function cleanCaseStudies() {
  db.exec("DELETE FROM case_studies WHERE title LIKE 'test-%' OR client_name LIKE 'test-%'");
}

/**
 * makeInput - Build a default CaseStudyInput for tests.
 */
function makeInput(overrides: Partial<CaseStudyInput> = {}): CaseStudyInput {
  return {
    title: 'test-case-title',
    client_name: 'test-client',
    industry: 'Tecnología',
    challenge: 'test-challenge',
    solution: 'test-solution',
    results: ['+100% eficiencia', '-50% costos'],
    quote: 'test-quote',
    author: 'test-author',
    role: 'CEO',
    logo_url: '/static/logos/test.webp',
    featured: true,
    country: 'both',
    ...overrides,
  };
}

/**
 * Social Proof - Tests for landing integration and public API.
 */
describe('Social Proof', () => {
  beforeAll(() => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    if (!process.env.SESSION_SECRET) {
      process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
    }
  });

  beforeEach(() => {
    cleanCaseStudies();
  });

  it('el endpoint público /api/case-studies/:id devuelve un caso destacado', async () => {
    const created = createCaseStudy(makeInput({ title: 'test-public-detail', client_name: 'test-public-client' }));
    const res = await app.request(`/api/case-studies/${created.id}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; caseStudy: { id: number; title: string; clientName: string; results: string[] } };
    expect(body.ok).toBe(true);
    expect(body.caseStudy.id).toBe(created.id);
    expect(body.caseStudy.title).toBe('test-public-detail');
    expect(body.caseStudy.clientName).toBe('test-public-client');
    expect(body.caseStudy.results).toEqual(['+100% eficiencia', '-50% costos']);
  });

  it('el endpoint público /api/case-studies/:id devuelve 404 si no existe', async () => {
    const res = await app.request('/api/case-studies/999999');
    expect(res.status).toBe(404);
    const body = (await res.json()) as { ok: boolean; error: string };
    expect(body.ok).toBe(false);
    expect(body.error).toContain('no encontrado');
  });

  it('el endpoint público /api/case-studies/:id devuelve 400 para IDs inválidos', async () => {
    const res = await app.request('/api/case-studies/abc');
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: boolean; error: string };
    expect(body.ok).toBe(false);
    expect(body.error).toContain('inválido');
  });

  it('caseStudySocialProofPreview renderiza logo, resultados y testimonio', () => {
    const created = createCaseStudy(makeInput({ title: 'test-preview', client_name: 'test-preview-client' }));
    const html = caseStudySocialProofPreview(created);
    expect(html).toContain('test-preview');
    expect(html).toContain('test-preview-client');
    expect(html).toContain('test-quote');
    expect(html).toContain('+100% eficiencia');
    expect(html).toContain('/static/logos/test.webp');
  });

  it('caseStudySocialProofPreview usa inicial del cliente cuando no hay logo', () => {
    const created = createCaseStudy(makeInput({ title: 'test-no-logo', client_name: 'test-no-logo-client', logo_url: null }));
    const html = caseStudySocialProofPreview(created);
    expect(html).toContain('test-no-logo-client');
    expect(html).not.toContain('/static/logos/test.webp');
    expect(html).toContain('>t<');
  });

  it('elimina casos de prueba al finalizar', () => {
    const created = createCaseStudy(makeInput({ title: 'test-cleanup', client_name: 'test-cleanup-client' }));
    expect(deleteCaseStudy(created.id)).toBe(true);
  });
});
