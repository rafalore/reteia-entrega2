/**
 * bulk-schedule.test.ts - Unit and integration tests for bulk CSV scheduling.
 *
 * Covers CSV parsing validation, content-type inference, row limits, bundled template
 * parsing, and database integration for bulk jobs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach } from 'bun:test';
import {
  parseBulkScheduleCsv,
  BULK_SCHEDULE_TEMPLATE,
  MAX_BULK_SCHEDULE_ROWS,
  type BulkScheduleResult,
} from './bulk-schedule';
import {
  db,
  createBulkScheduledDraftAndPublication,
  createBulkUploadJob,
  updateBulkUploadJob,
  listBulkUploadJobs,
  getBulkUploadJobById,
} from './db';

/**
 * parseBulkScheduleCsv - Tests CSV parsing and validation.
 *
 * Verifies valid rows, content-type inference, required-field validation,
 * header/empty input rejection, status defaults, row limits, and the bundled template.
 */
describe('parseBulkScheduleCsv', () => {
  it('parses valid CSV rows', () => {
    const csv = `title,content,channel,scheduled_at,status,image_url,tags,content_type
"Primer post","Contenido corto","linkedin_personal","2026-08-10T09:00:00Z","pending","https://img.com/a.jpg","tag1,tag2","post"`;
    const result = parseBulkScheduleCsv(csv);
    expect(result.rows.length).toBe(1);
    expect(result.errors.length).toBe(0);
    const row = result.rows[0];
    expect(row.title).toBe('Primer post');
    expect(row.channel).toBe('linkedin_personal');
    expect(row.scheduled_at).toBe('2026-08-10T09:00:00.000Z');
    expect(row.status).toBe('pending');
    expect(row.content_type).toBe('post');
    expect(row.tags).toEqual(['tag1', 'tag2']);
  });

  it('infers content_type from length when omitted', () => {
    const csv = `title,content,channel,scheduled_at
"Corto","corto","twitter","2026-08-10T09:00:00Z"
"Largo","${'a'.repeat(1001)}","blog","2026-08-10T09:00:00Z"`;
    const result = parseBulkScheduleCsv(csv);
    expect(result.rows.length).toBe(2);
    expect(result.rows[0].content_type).toBe('post');
    expect(result.rows[1].content_type).toBe('article');
  });

  it('reports missing required fields with row numbers', () => {
    const csv = `title,content,channel,scheduled_at
,"Contenido","linkedin_personal","2026-08-10T09:00:00Z"
"Título",,"twitter","2026-08-10T09:00:00Z"
"Título","Contenido","canal_invalido","2026-08-10T09:00:00Z"
"Título","Contenido","blog","fecha-mala"`;
    const result = parseBulkScheduleCsv(csv);
    expect(result.rows.length).toBe(0);
    expect(result.errors.length).toBe(4);
    expect(result.errors.map((e) => e.field)).toEqual(['title', 'content', 'channel', 'scheduled_at']);
    expect(result.errors.map((e) => e.row)).toEqual([2, 3, 4, 5]);
  });

  it('rejects CSV with missing headers', () => {
    const result = parseBulkScheduleCsv('foo,bar\n1,2');
    expect(result.rows.length).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].field).toBe('headers');
  });

  it('rejects empty CSV', () => {
    const result = parseBulkScheduleCsv('   \n\n  ');
    expect(result.rows.length).toBe(0);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].field).toBe('csv');
  });

  it('defaults status to pending when invalid or missing', () => {
    const csv = `title,content,channel,scheduled_at,status
"Título","Contenido","blog","2026-08-10T09:00:00Z",""
"Título","Contenido","blog","2026-08-10T09:00:00Z","desconocido"`;
    const result = parseBulkScheduleCsv(csv);
    expect(result.rows.length).toBe(2);
    expect(result.rows.every((r) => r.status === 'pending')).toBe(true);
  });

  it('respects the 500 row limit', () => {
    let csv = 'title,content,channel,scheduled_at\n';
    // Generate one row beyond the configured maximum.
    for (let i = 0; i < MAX_BULK_SCHEDULE_ROWS + 5; i++) {
      csv += `"Título ${i}","Contenido","blog","2026-08-10T09:00:00Z"\n`;
    }
    const result = parseBulkScheduleCsv(csv);
    expect(result.rows.length).toBe(MAX_BULK_SCHEDULE_ROWS);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].message).toContain('500');
  });

  it('parses the bundled template', () => {
    const result = parseBulkScheduleCsv(BULK_SCHEDULE_TEMPLATE);
    expect(result.rows.length).toBe(2);
    expect(result.errors.length).toBe(0);
    expect(result.rows[0].channel).toBe('linkedin_personal');
    expect(result.rows[1].channel).toBe('blog');
  });
});


/**
 * Bulk schedule DB integration - Tests bulk-schedule database helpers.
 *
 * Verifies that a draft and pending publication are created atomically and that
 * bulk upload jobs can be created, updated, and listed.
 */
describe('Bulk schedule DB integration', () => {
  beforeEach(() => {
    db.exec("DELETE FROM publications WHERE draft_id IN (SELECT id FROM drafts WHERE title LIKE 'bulk-%')");
    db.exec("DELETE FROM drafts WHERE title LIKE 'bulk-%'");
    db.exec("DELETE FROM bulk_upload_jobs WHERE filename LIKE 'bulk-test-%'");
  });

  it('creates a draft and a pending publication in one transaction', () => {
    const result = createBulkScheduledDraftAndPublication({
      title: 'bulk-test-post',
      content: 'Contenido de prueba',
      channel: 'linkedin_personal',
      scheduled_at: '2026-08-10T09:00:00.000Z',
      status: 'pending',
      image_url: 'https://example.com/image.jpg',
      tags: ['tag1', 'tag2'],
      content_type: 'post',
    });

    expect(result.draftId).toBeGreaterThan(0);
    expect(result.publicationId).toBeGreaterThan(0);

    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(result.draftId) as any;
    expect(draft.title).toBe('bulk-test-post');
    expect(draft.status).toBe('pending');
    expect(draft.keywords).toBe('tag1, tag2');
    expect(draft.hero_image).toBe('https://example.com/image.jpg');

    const publication = db.prepare('SELECT * FROM publications WHERE id = ?').get(result.publicationId) as any;
    expect(publication.draft_id).toBe(result.draftId);
    expect(publication.channel).toBe('linkedin_personal');
    expect(publication.status).toBe('pending');
    // CW-172: la escritura normaliza a naive UTC (mismo criterio del tick).
    expect(publication.scheduled_at).toBe('2026-08-10 09:00:00');
  });

  it('creates and updates a bulk upload job', () => {
    const job = createBulkUploadJob({
      filename: 'bulk-test-jobs.csv',
      totalRows: 10,
      successRows: 8,
      errorRows: 2,
      errorsJson: [{ row: 3, message: 'Error' }],
      status: 'completed',
    });

    expect(job.filename).toBe('bulk-test-jobs.csv');
    expect(job.total_rows).toBe(10);

    const fetched = getBulkUploadJobById(job.id);
    expect(fetched).not.toBeUndefined();
    expect(fetched?.success_rows).toBe(8);

    updateBulkUploadJob(job.id, { success_rows: 9, error_rows: 1 });
    const updated = getBulkUploadJobById(job.id);
    expect(updated?.success_rows).toBe(9);
    expect(updated?.error_rows).toBe(1);

    const jobs = listBulkUploadJobs(10);
    expect(jobs.some((j) => j.id === job.id)).toBe(true);
  });
});
