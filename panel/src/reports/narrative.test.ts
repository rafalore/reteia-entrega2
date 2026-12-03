/**
 * narrative.test.ts - Tests narrative report generation and email delivery
 *
 * Verifies that generateNarrativeReport persists LLM-generated summaries
 * to SQLite, enriches them with social metrics, and that
 * sendNarrativeReportByEmail dispatches reports to active subscribers
 * via the configured email provider. Uses mocked LLM and email-sender
 * modules to isolate behavior from external services.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from '../llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

// Ensure minimum-length secrets are present for cryptography used by the panel.
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-minimum-32-characters-long';
process.env.PANEL_ENCRYPTION_KEY = process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-minimum-32-characters';

import {
  db,
  getNarrativeReport,
  createEmailSubscription,
} from '../db';
import { generateNarrativeReport, sendNarrativeReportByEmail } from './narrative';

// Mutable response text returned by the mocked LLM.
let llmResponse = '';

// Mutable result returned by the mocked email provider.
let emailResult: { success: boolean; provider?: string; error?: string } = { success: true, provider: 'sendgrid' };

// Replace the LLM module with deterministic responses during tests.
mock.module('../llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse }),
  buildSystemPrompt: (content: string) => content || 'Sos un reportero de prueba.',
}));

// Restore the real LLM module after all tests to avoid leaking mocks.
afterAll(() => {
  mock.module('../llm', () => __realLlm);
});

// Replace the email sender so outbound messages are captured, not sent.
mock.module('../email-sender', () => ({
  sendEmail: mock(() => Promise.resolve(emailResult)),
}));

/**
 * cleanTables - Remove all rows touched by narrative report tests.
 *
 * Wipes metrics, publications, drafts, reports and email configuration
 * so each test starts from a known empty state.
 */
function cleanTables() {
  db.exec('DELETE FROM social_metrics');
  db.exec('DELETE FROM publications');
  db.exec('DELETE FROM drafts');
  db.exec('DELETE FROM narrative_reports');
  db.exec('DELETE FROM email_subscriptions');
  db.exec('DELETE FROM email_settings');
  db.exec('DELETE FROM email_providers');
}

/**
 * Reportes narrativos - End-to-end coverage of report creation and mailing.
 */
describe('Reportes narrativos', () => {
  beforeEach(() => {
    cleanTables();
    llmResponse = '';
  });

  afterEach(() => {
    cleanTables();
  });

  // Verifies that a report is persisted, titled, and enriched with metrics.
  it('generateNarrativeReport persiste una fila', async () => {
    llmResponse = 'Resumen ejecutivo de prueba.\n\nLa publicación A tuvo buen engagement.\n- Punto 1\n- Punto 2';

    const report = await generateNarrativeReport('weekly');

    expect(report.id).toBeGreaterThan(0);
    expect(report.period).toBe('weekly');
    expect(report.title).toMatch(/Informe narrativo - weekly - \d{4}-\d{2}-\d{2}/);
    expect(report.summary).toBe('Resumen ejecutivo de prueba.');
    expect(report.content).toContain('Resumen ejecutivo de prueba.');
    expect(report.metrics_json).toContain('network_performance');
    expect(report.metrics_json).toContain('successful_publications');

    const fetched = getNarrativeReport(report.id);
    expect(fetched).not.toBeUndefined();
    expect(fetched?.content).toBe(report.content);
  });

  // Verifies that email subscribers receive the report and sent_at is recorded.
  it('sendNarrativeReportByEmail envía a los suscriptores', async () => {
    llmResponse = 'Contenido de informe para email.';
    emailResult = { success: true, provider: 'sendgrid' };
    const report = await generateNarrativeReport('weekly');

    createEmailSubscription('test@example.com', 'Tester', ['weekly_report']);

    const result = await sendNarrativeReportByEmail(report.id);

    expect(result.sent).toBe(1);
    expect(result.errors).toEqual([]);

    // Re-import the mocked module to inspect call arguments.
    const { sendEmail } = await import('../email-sender');
    const mockSend = sendEmail as ReturnType<typeof mock>;
    expect(mockSend.mock.calls.length).toBe(1);

    const args = mockSend.mock.calls[0][0];
    expect(args.to).toBe('test@example.com');
    expect(args.subject).toBe(report.title);
    expect(args.textBody).toContain(report.content);
    expect(args.htmlBody).toContain('Contenido de informe');

    const updated = getNarrativeReport(report.id);
    expect(updated?.sent_at).not.toBeNull();
  });

  // Verifies that provider failures are collected without throwing.
  it('sendNarrativeReportByEmail acumula errores de providers', async () => {
    llmResponse = 'Contenido de informe para email.';
    emailResult = { success: false, error: 'provider rejected' };
    const report = await generateNarrativeReport('weekly');

    createEmailSubscription('test@example.com', 'Tester', ['weekly_report']);

    const result = await sendNarrativeReportByEmail(report.id);

    expect(result.sent).toBe(0);
    expect(result.errors[0]).toContain('provider rejected');
  });
});
