// GNORM CW10: env-driven provider order for the fallback cascade + Hugging Face family.
import { afterEach, describe, expect, it } from 'bun:test';
import { fallbackChainRank, envOnlyProviders } from './llm';

afterEach(() => { delete process.env.LLM_FALLBACK_CHAIN; delete process.env.FALLBACK_CHAIN; delete process.env.LLM_PROVIDER; delete process.env.HF_TOKEN; delete process.env.GROQ_API_KEY; });

describe('LLM_FALLBACK_CHAIN', () => {
  it('unset: every provider ranks 0 (UI sort_order decides, unchanged behavior)', () => {
    expect(fallbackChainRank('groq')).toBe(0);
    expect(fallbackChainRank('huggingface')).toBe(0);
  });
  it('set: providers follow the env order, unlisted go last, case/space tolerant', () => {
    process.env.LLM_FALLBACK_CHAIN = ' Ollama, groq ,openrouter,huggingface';
    const order = ['huggingface', 'anthropic', 'ollama', 'openrouter', 'groq'].sort((a, b) => fallbackChainRank(a) - fallbackChainRank(b));
    expect(order).toEqual(['ollama', 'groq', 'openrouter', 'huggingface', 'anthropic']);
  });
  it('consigna names: FALLBACK_CHAIN alias + LLM_PROVIDER first', () => {
    process.env.FALLBACK_CHAIN = 'ollama,groq,openrouter,huggingface';
    process.env.LLM_PROVIDER = 'groq';
    const order = ['ollama', 'openrouter', 'groq', 'huggingface'].sort((a, b) => fallbackChainRank(a) - fallbackChainRank(b));
    expect(order).toEqual(['groq', 'ollama', 'openrouter', 'huggingface']);
  });
  it('providers configured only in .env join the cascade (no panel row needed), ordered by the chain', () => {
    const savedOr = process.env.OPENROUTER_API_KEY; delete process.env.OPENROUTER_API_KEY; // bun auto-loads .env
    process.env.FALLBACK_CHAIN = 'ollama,groq,huggingface';
    process.env.GROQ_API_KEY = ('gsk_' + 'test_only');
    process.env.HF_TOKEN = ('hf_' + 'test_only');
    const env = envOnlyProviders([{ provider: 'openrouter' }]);
    expect(env.map((p) => p.provider_key).sort()).toEqual(['groq', 'huggingface', 'ollama']);
    const order = [...env].sort((a, b) => a.priority - b.priority).map((p) => p.provider_key);
    expect(order).toEqual(['ollama', 'groq', 'huggingface']);
    expect(envOnlyProviders([{ provider: 'groq' }, { provider: 'ollama' }]).map((p) => p.provider_key)).toEqual(['huggingface']);
    if (savedOr !== undefined) process.env.OPENROUTER_API_KEY = savedOr;
  });
});
