/**
 * @file test-providers.ts
 * @brief Provider chain probe — the "test button" for every configured LLM provider (CW-150).
 *
 * @description
 * Sends a minimal chat-completions request to EACH provider in the configured
 * fallback chain (`config.llmProviders`, built from the catalog in
 * `config.ts`) and reports ok/fail + latency per provider. Also lists the
 * catalog providers that are SKIPPED because they have no API key, so the
 * operator sees the full picture at a glance.
 *
 * Usage (from `assistant/`):
 *   bun run test:providers
 *
 * Exit code: 0 when every configured provider answered, 1 otherwise (no
 * provider configured, or at least one failure). Real network calls; keys
 * come from the environment / `.env` and are never printed.
 *
 * Related files:
 *   - `config.ts`: `LLM_PROVIDER_CATALOG`, `buildLlmChain`.
 *   - `llm.ts`: exported per-family call functions.
 */

import { config, LLM_PROVIDER_CATALOG } from '../src/config';
import { callOllama, callOpenAiCompatible } from '../src/llm';

// Groq (and other strict json_object providers) reject prompts that do not
// contain the word "json" when response_format=json_object is set — the probe
// reuses the production call path, so the prompt must mention JSON.
const PROBE_PROMPT = 'Reply with a JSON object: {"ok": true}';

interface ProbeRow {
  name: string;
  kind: string;
  model: string;
  ok: boolean;
  latencyMs: number;
  error?: string;
}

async function probeOne(provider: (typeof config.llmProviders)[number]): Promise<ProbeRow> {
  const row: ProbeRow = { name: provider.name, kind: provider.kind, model: provider.model, ok: false, latencyMs: 0 };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), provider.timeoutMs);
  const start = Date.now();
  try {
    const result = provider.kind === 'ollama'
      ? await callOllama(provider, [{ role: 'user', content: PROBE_PROMPT }], controller.signal)
      : await callOpenAiCompatible(provider, [{ role: 'user', content: PROBE_PROMPT }], controller.signal);
    row.latencyMs = Date.now() - start;
    row.ok = result.success && result.text.trim().length > 0;
    if (!row.ok) row.error = result.error || 'empty response';
  } catch (err: any) {
    row.latencyMs = Date.now() - start;
    row.error = err?.message || String(err);
  } finally {
    clearTimeout(timer);
  }
  return row;
}

async function main(): Promise<number> {
  console.log('LLM provider probe (CW-150) — chain order = fallback order\n');

  const skipped = LLM_PROVIDER_CATALOG.filter((e) => !process.env[`${e.envPrefix}_API_KEY`]);
  if (skipped.length) {
    console.log(`Skipped (no API key configured): ${skipped.map((e) => e.name).join(', ')}\n`);
  }

  const chain = config.llmProviders;
  if (!chain.length) {
    console.log('RESULT: no providers configured — the assistant answers with the degraded response (all OFF).');
    return 1;
  }

  const rows: ProbeRow[] = [];
  for (const provider of chain) {
    process.stdout.write(`probing ${provider.name} (${provider.model}) ... `);
    const row = await probeOne(provider);
    rows.push(row);
    console.log(row.ok ? `OK ${row.latencyMs}ms` : `FAIL ${row.latencyMs}ms — ${row.error}`);
  }

  const failed = rows.filter((r) => !r.ok);
  console.log(`\nRESULT: ${rows.length - failed.length}/${rows.length} providers OK.`);
  if (failed.length) {
    console.log(`Failing: ${failed.map((r) => `${r.name} (${r.error})`).join('; ')}`);
    return 1;
  }
  return 0;
}

process.exit(await main());
