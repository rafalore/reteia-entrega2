// GNORM CW10: print the active LLM provider chain (the order the router tries on 429/timeout), without
// secrets: provider, name, model, endpoint host, key present yes/no. Equivalent of `python llm_router.py`.
import { getActiveLlmConfigs } from '../src/db';
import { fallbackChainRank } from '../src/llm';

const rows = getActiveLlmConfigs()
  .map((c) => ({ c, rank: fallbackChainRank(c.provider) + (typeof c.sort_order === 'number' ? c.sort_order : 0) - (c.is_default ? 0.5 : 0) }))
  .sort((a, b) => a.rank - b.rank);
console.log(`LLM_FALLBACK_CHAIN=${process.env.LLM_FALLBACK_CHAIN || '(unset: panel order)'}`);
rows.forEach(({ c }, i) => {
  let host = '-'; try { host = c.endpoint ? new URL(c.endpoint).host : '-'; } catch { /* keep - */ }
  console.log(`${i + 1}. ${c.provider} · ${c.name} · ${c.model} · ${host} · key=${c.api_key ? 'yes' : 'no'}`);
});
console.log(`LLM_CHAIN_OK providers=${rows.length}`);
