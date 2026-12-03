// GNORM N22 + ADR-001 v1.1 (co-signed 2007+2010): zod is the source of shared contracts.
// Writes contracts/generated/<name>.schema.json from the zod schemas; `--check` fails when a file is stale.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import { ProblemSchema } from '../src/problem-schema';
import { LogRecordSchema } from '../src/logrecord-schema';
import { IntentPayloadSchema, ProposalSchema, JsonPatchOpSchema, ConfirmRequestSchema, TraceEventSchema } from '../src/cowork/contracts';

const OUT = 'contracts/generated';
const contracts: Record<string, { schema: z.ZodType; id: string; title: string }> = {
  'problem.v1': { schema: ProblemSchema, id: 'cw:contract:problem:1.0.0', title: 'HTTP error body (RFC 9457 + legacy key)' },
  'cowork-intent.v1': { schema: IntentPayloadSchema, id: 'cw:contract:cowork-intent:1.0.0', title: 'Co-Work intent payload (UI -> agent)' },
  'cowork-proposal.v1': { schema: ProposalSchema, id: 'cw:contract:cowork-proposal:1.0.0', title: 'HITL proposal with exact field diffs' },
  'cowork-jsonpatch-op.v1': { schema: JsonPatchOpSchema, id: 'cw:contract:cowork-jsonpatch-op:1.0.0', title: 'RFC 6902 JSON Patch op (add/remove/replace)' },
  'cowork-confirm.v1': { schema: ConfirmRequestSchema, id: 'cw:contract:cowork-confirm:1.0.0', title: 'HITL confirm request (approved must be true)' },
  'cowork-trace-event.v1': { schema: TraceEventSchema, id: 'cw:contract:cowork-trace-event:1.0.0', title: 'Co-Work trace event (selection -> applied)' },
  'logrecord.v1': { schema: LogRecordSchema, id: 'cw:contract:logrecord:1.2.0', title: 'One JSON log line (OpenTelemetry Logs Data Model subset)' },
};
mkdirSync(OUT, { recursive: true });
let stale = 0;
for (const [name, c] of Object.entries(contracts)) {
  const json = `${JSON.stringify({ $id: c.id, title: c.title, ...z.toJSONSchema(c.schema) }, null, 1)}\n`;
  const path = `${OUT}/${name}.schema.json`;
  if (process.argv.includes('--check')) { if (!existsSync(path) || readFileSync(path, 'utf8') !== json) { stale++; console.log(`STALE ${path}`); } }
  else writeFileSync(path, json);
}
console.log(`GEN_CONTRACTS ${stale ? 'FAIL' : 'OK'} contracts=${Object.keys(contracts).length} stale=${stale}`);
process.exit(stale ? 1 : 0);
