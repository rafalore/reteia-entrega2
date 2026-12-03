/**
 * status-labels.test.ts - Microcopy de estados en las 4 superficies.
 *
 * Verifica que cada mapeo traduce los status técnicos reales (confirmados en
 * el código: publications.status, jobs.ts JobStatus, account_health_logs via
 * social-intel/accounts.ts, drafts.status) y que un status desconocido se
 * devuelve crudo (passthrough, nunca vacío).
 */
import { describe, it, expect } from 'bun:test';
import {
  publicationStatusLabel,
  jobStatusLabel,
  healthStatusLabel,
  healthBadgeClass,
  reviewStatusLabel,
} from './status-labels';

describe('publicationStatusLabel', () => {
  it('mapea los estados reales de publications', () => {
    expect(publicationStatusLabel('pending')).toBe('Esperando');
    expect(publicationStatusLabel('success')).toBe('Publicado');
    expect(publicationStatusLabel('error')).toBe('Falló — tocá Reintentar');
  });

  it('cubre draft/scheduled que llegan desde dashboards', () => {
    expect(publicationStatusLabel('draft')).toBe('Borrador');
    expect(publicationStatusLabel('scheduled')).toBe('Programado');
    expect(publicationStatusLabel('published')).toBe('Publicado');
  });

  it('status desconocido pasa crudo', () => {
    expect(publicationStatusLabel('weird')).toBe('weird');
  });
});

describe('jobStatusLabel', () => {
  it('mapea los 5 estados de JobStatus (src/jobs.ts)', () => {
    expect(jobStatusLabel('pending')).toBe('En espera');
    expect(jobStatusLabel('running')).toBe('Trabajando…');
    expect(jobStatusLabel('done')).toBe('Listo');
    expect(jobStatusLabel('failed')).toBe('Falló — avisá a soporte');
    expect(jobStatusLabel('dead')).toBe('Detenido');
  });

  it('queued (alias defensivo) también resuelve', () => {
    expect(jobStatusLabel('queued')).toBe('En espera');
  });

  it('status desconocido pasa crudo', () => {
    expect(jobStatusLabel('paused')).toBe('paused');
  });
});

describe('healthStatusLabel', () => {
  it('mapea los estados reales escritos por checkAllAccountsHealth', () => {
    expect(healthStatusLabel('ok')).toBe('Todo bien');
    expect(healthStatusLabel('warning')).toBe('Vence pronto — se renueva sola');
    expect(healthStatusLabel('error')).toBe('Problema de conexión — reconectá la cuenta');
    expect(healthStatusLabel('inactive')).toBe('Sin usar');
  });

  it('healthBadgeClass acompaña el label con la clase de badge correcta', () => {
    expect(healthBadgeClass('ok')).toBe('approved');
    expect(healthBadgeClass('warning')).toBe('pending');
    expect(healthBadgeClass('error')).toBe('rejected');
    expect(healthBadgeClass('inactive')).toBe('default');
    expect(healthBadgeClass('other')).toBe('default');
  });
});

describe('reviewStatusLabel', () => {
  it('mapea los estados reales de drafts en revisión', () => {
    expect(reviewStatusLabel('pending')).toBe('Para revisar');
    expect(reviewStatusLabel('approved')).toBe('Aprobado');
    expect(reviewStatusLabel('rejected')).toBe('Rechazado');
    expect(reviewStatusLabel('published')).toBe('Publicado');
    expect(reviewStatusLabel('draft')).toBe('Borrador');
  });

  it('status desconocido pasa crudo', () => {
    expect(reviewStatusLabel('archived')).toBe('archived');
  });
});
