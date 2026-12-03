/**
 * lang-directive.test.ts - Visitor language detection + directive injection.
 *
 * Covers: es/en/pt/zh detection heuristics and that non-Spanish messages get
 * an explicit, non-negotiable language directive prepended for the LLM while
 * Spanish passes through untouched.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { detectLanguage, translateForRetrieval, withLangDirective } from './orchestrator';
import { __setProviderCallForTest } from './llm';
import { config } from './config';

describe('detectLanguage', () => {
  test('detects English', () => {
    expect(detectLanguage('Do you offer fiber optic plans for companies?')).toBe('en');
    expect(detectLanguage('How can I contact your sales team?')).toBe('en');
  });

  test('detects Spanish', () => {
    expect(detectLanguage('¿Tienen servicios de monitoreo de redes?')).toBe('es');
    expect(detectLanguage('Cuánto sale un enlace dedicado en Salta?')).toBe('es');
    expect(detectLanguage('Necesito un presupuesto para mi empresa')).toBe('es');
  });

  test('unaccented short Spanish defaults to es (regression)', () => {
    expect(detectLanguage('necesito poner camaras de vigilancia')).toBe('es');
    expect(detectLanguage('tienes IOT?')).toBe('es');
    expect(detectLanguage('quiero contratar internet')).toBe('es');
    expect(detectLanguage('donde estan ubicados')).toBe('es');
  });

  test('detects Portuguese', () => {
    expect(detectLanguage('Vocês oferecem planos de fibra óptica?')).toBe('pt');
    expect(detectLanguage('Quanto custa o monitoramento de rede?')).toBe('pt');
    expect(detectLanguage('Gostaria de um orçamento, obrigado')).toBe('pt');
  });

  test('detects Chinese', () => {
    expect(detectLanguage('你们提供企业光纤网络服务吗？')).toBe('zh');
    expect(detectLanguage('请告诉我价格')).toBe('zh');
  });

  test('Chinese beats other markers when mixed', () => {
    expect(detectLanguage('¿precio? 你们的价格是多少')).toBe('zh');
  });
});

describe('withLangDirective', () => {
  test('Spanish passes through unchanged', () => {
    expect(withLangDirective('hola', 'es')).toBe('hola');
  });

  test('English gets an English-only directive', () => {
    const out = withLangDirective('Do you offer wifi?', 'en');
    expect(out).toContain('Respond ONLY in English');
    expect(out).toContain('Do you offer wifi?');
    expect(out).not.toBe('Do you offer wifi?');
  });

  test('Portuguese gets a pt-only directive', () => {
    const out = withLangDirective('Vocês têm IoT?', 'pt');
    expect(out).toContain('APENAS em português');
    expect(out).toContain('Vocês têm IoT?');
  });

  test('Chinese gets a zh-only directive', () => {
    const out = withLangDirective('你们提供IoT吗？', 'zh');
    expect(out).toContain('简体中文');
    expect(out).toContain('你们提供IoT吗？');
  });
});

const DUMMY_PROVIDERS = [
  { name: 'p1', model: 'm', endpoint: 'http://x', apiKey: 'k', timeoutMs: 1000, priority: 1 },
];

describe('translateForRetrieval', () => {
  // routeChat() defaults to the global config chain, which other test files
  // mutate; pin a dummy chain here so this block is order-independent.
  beforeEach(() => { (config as any).llmProviders = DUMMY_PROVIDERS; });
  afterEach(() => { (config as any).llmProviders = []; __setProviderCallForTest(); });
  test('Spanish passes through without calling the LLM', async () => {
    let called = false;
    __setProviderCallForTest(async () => { called = true; return { success: true, text: 'x' }; });
    const out = await translateForRetrieval('¿Tienen fibra óptica?', 'es');
    expect(out).toBe('¿Tienen fibra óptica?');
    expect(called).toBe(false);
  });

  test('English query is translated to Spanish for retrieval', async () => {
    let seenSystem = '';
    __setProviderCallForTest(async (_p, messages) => {
      seenSystem = messages[0].content;
      return { success: true, text: '"¿Ofrecen planes de fibra óptica para empresas?"' };
    });
    const out = await translateForRetrieval('Do you offer fiber optic plans for companies?', 'en');
    expect(out).toBe('¿Ofrecen planes de fibra óptica para empresas?');
    expect(seenSystem).toContain('Spanish');
    __setProviderCallForTest();
  });

  test('strips surrounding quotes from the translation', async () => {
    __setProviderCallForTest(async () => ({ success: true, text: '“presupuesto de red wifi”' }));
    const out = await translateForRetrieval('wifi network budget', 'en');
    expect(out).toBe('presupuesto de red wifi');
    __setProviderCallForTest();
  });

  test('fail-open: provider error returns the original message', async () => {
    __setProviderCallForTest(async () => ({ success: false, text: '', error: 'boom' }));
    const msg = 'Do you offer IoT sensors?';
    expect(await translateForRetrieval(msg, 'en')).toBe(msg);
    __setProviderCallForTest();
  });

  test('fail-open: empty translation returns the original message', async () => {
    __setProviderCallForTest(async () => ({ success: true, text: '   ' }));
    const msg = '价格是多少？';
    expect(await translateForRetrieval(msg, 'zh')).toBe(msg);
    __setProviderCallForTest();
  });

  test('empty input returns unchanged without calling the LLM', async () => {
    let called = false;
    __setProviderCallForTest(async () => { called = true; return { success: true, text: 'x' }; });
    expect(await translateForRetrieval('   ', 'en')).toBe('   ');
    expect(called).toBe(false);
    __setProviderCallForTest();
  });
});
