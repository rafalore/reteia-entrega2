// GNORM N22 + ADR-001 v1.1 (co-signed 2007+2010): zod is the source of shared contracts.
// Writes contracts/generated/<name>.schema.json from the zod schemas; `--check` fails when a file is stale.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import { ProblemSchema } from '../src/problem-schema';
import { LogRecordSchema } from '../src/logrecord-schema';
import { IntentPayloadSchema, ProposalSchema, JsonPatchOpSchema, ConfirmRequestSchema, TraceEventSchema, IntentResponseSchema } from '../src/cowork/contracts';

const OUT = 'contracts/generated';
const contracts: Record<string, { schema: z.ZodType; id: string; title: string; io?: 'input' | 'output' }> = {
  'problem.v1': { schema: ProblemSchema, id: 'cw:contract:problem:1.0.0', title: 'HTTP error body (RFC 9457 + legacy key)' },
  // io 'input': what a client may SEND (constraints optional, defaulted to {} server-side).
  'cowork-intent.v1': { schema: IntentPayloadSchema, id: 'cw:contract:cowork-intent:1.0.0', title: 'Co-Work intent payload (UI -> agent)', io: 'input' },
  'cowork-intent-response.v1': { schema: IntentResponseSchema, id: 'cw:contract:cowork-intent-response:1.0.0', title: 'Co-Work intent response (HITL card + skill/provider/model)' },
  'cowork-proposal.v1': { schema: ProposalSchema, id: 'cw:contract:cowork-proposal:1.0.0', title: 'HITL proposal with exact field diffs' },
  'cowork-jsonpatch-op.v1': { schema: JsonPatchOpSchema, id: 'cw:contract:cowork-jsonpatch-op:1.0.0', title: 'RFC 6902 JSON Patch op (add/remove/replace)' },
  'cowork-confirm.v1': { schema: ConfirmRequestSchema, id: 'cw:contract:cowork-confirm:1.0.0', title: 'HITL confirm request (approved must be true)' },
  'cowork-trace-event.v1': { schema: TraceEventSchema, id: 'cw:contract:cowork-trace-event:1.0.0', title: 'Co-Work trace event (selection -> applied)' },
  'logrecord.v1': { schema: LogRecordSchema, id: 'cw:contract:logrecord:1.2.0', title: 'One JSON log line (OpenTelemetry Logs Data Model subset)' },
};
/** zod emits `additionalProperties: {}` for open objects; the canonical form (contracts/problem.v1.schema.json) is `true`. */
export const normalizeOpen = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(normalizeOpen);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'additionalProperties' && x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 0 ? true : normalizeOpen(x)]));
};
export const contractJson = (c: { schema: z.ZodType; id: string; title: string; io?: 'input' | 'output' }) =>
  `${JSON.stringify({ $id: c.id, title: c.title, ...(normalizeOpen(z.toJSONSchema(c.schema, { io: c.io ?? 'output' })) as object) }, null, 1)}\n`;
if (import.meta.main) {
mkdirSync(OUT, { recursive: true });
let stale = 0;
for (const [name, c] of Object.entries(contracts)) {
  const json = contractJson(c);
  const path = `${OUT}/${name}.schema.json`;
  if (process.argv.includes('--check')) { if (!existsSync(path) || readFileSync(path, 'utf8') !== json) { stale++; console.log(`STALE ${path}`); } }
  else writeFileSync(path, json);
}
console.log(`GEN_CONTRACTS ${stale ? 'FAIL' : 'OK'} contracts=${Object.keys(contracts).length} stale=${stale}`);
process.exit(stale ? 1 : 0);
}
