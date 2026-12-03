/**
 * problem-schema.ts - zod source of the shared contract cw:contract:problem:1.0.0 (GNORM N22).
 * `contracts/problem.v1.schema.json` (2010-authored, canonical) must stay equivalent to
 * `z.toJSONSchema(ProblemSchema)`; src/problem-schema.test.ts checks that parity on every run.
 */
import { z } from 'zod';

export const ProblemSchema = z.looseObject({
  type: z.string().describe("URI or 'about:blank'; stable per error kind, e.g. 'urn:cw:error:unauthorized'"),
  title: z.string().describe('short EN summary, stable per type'),
  status: z.int().min(400).max(599),
  detail: z.string().describe('user-facing message (ES); never secrets, stack traces or other-tenant data'),
  instance: z.string().optional(),
  code: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/).describe('machine code').optional(),
  error: z.string().describe('LEGACY Reteia key = detail (back-compat, optional)').optional(),
});
export type ProblemBody = z.infer<typeof ProblemSchema>;
