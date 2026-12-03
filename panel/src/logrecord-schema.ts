/**
 * logrecord-schema.ts - zod source of the shared contract cw:contract:logrecord:1.2.0 (OpenTelemetry Logs
 * Data Model subset), ADR-001 v1.1 (zod is the source), GNORM N51. Canonical copy (fleet contracts kit):
 * contracts/logrecord.v1.schema.json; src/logrecord-schema.test.ts checks parity and that toLogRecord validates.
 */
import { z } from 'zod';

export const LogRecordSchema = z.strictObject({
  ts: z.string().describe('RFC 3339 UTC with ms, e.g. 2026-11-28T03:10:00.123Z'),
  severity: z.enum(['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']),
  body: z.string(),
  service: z.string().describe('veneia | reteia | <component>'),
  logger: z.string().optional(),
  trace_id: z.string().regex(/^[0-9a-f]{32}$/).optional(),
  span_id: z.string().regex(/^[0-9a-f]{16}$/).optional(),
  tenant_id: z.string().optional(),
  attrs: z.record(z.string(), z.unknown()).describe("extra fields; values under sensitive keys are '[REDACTED]'").optional(),
  redaction: z.string().describe("redaction rules version applied, e.g. '1.2'").optional(),
});
export type LogRecord = z.infer<typeof LogRecordSchema>;
