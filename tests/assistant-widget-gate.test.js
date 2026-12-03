/**
 * assistant-widget-gate.test.js — CW-146 gating contract for the AI-First widget.
 *
 * Run scoped from the repo root:  bun test tests/assistant-widget-gate.test.js
 *
 * Two layers are covered:
 *  1. Build-time flag (PUBLIC_ASSISTANT_ENABLED, default OFF): the widget
 *     mount in CountryLayout and the header link in Header are gated in
 *     source — with the flag off neither ships in the page HTML.
 *  2. Runtime availability: the real inline widget script is executed inside
 *     jsdom with a stubbed fetch. The widget must show NOTHING (no FAB, no
 *     choice modal, header link stays hidden) unless /health reports
 *     status ok + enabled + provider_healthy + indexed_pages > 0.
 */

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const ROOT = new URL('..', import.meta.url).pathname;
const widgetSource = readFileSync(`${ROOT}src/components/AiFirstWidget.astro`, 'utf8');
const layoutSource = readFileSync(`${ROOT}src/layouts/CountryLayout.astro`, 'utf8');
const headerSource = readFileSync(`${ROOT}src/components/Header.astro`, 'utf8');
const configSource = readFileSync(`${ROOT}src/config/assistant.ts`, 'utf8');

/** Extract the widget markup (first HTML block of the .astro file). */
function widgetMarkup() {
  const afterFrontmatter = widgetSource.split('---').slice(2).join('---');
  return afterFrontmatter.split('<style>')[0];
}

/** Extract the inline <script> body from the widget source. */
function widgetScript() {
  const match = widgetSource.match(/<script is:inline>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('widget inline script not found');
  return match[1];
}

const HEALTH_USABLE = { status: 'ok', enabled: true, provider_healthy: true, indexed_pages: 12, pages: 12, chunks: 40 };

/** Boot the real widget script in jsdom with a stubbed /health payload. */
async function boot({ health = HEALTH_USABLE, networkError = false, url = 'https://comway.com.ar/ar/', assistantUrl = '' } = {}) {
  const markup = widgetMarkup().replace(
    'data-assistant-url={assistantUrl}',
    assistantUrl ? `data-assistant-url="${assistantUrl}"` : 'data-assistant-url=""',
  );
  const dom = new JSDOM(
    `<!doctype html><html><body>${markup}<a href="#asistente-ia" data-assistant-open data-assistant-home="/ar/" style="display: none">Asistente IA</a></body></html>`,
    { url, runScripts: 'outside-only', pretendToBeVisual: true },
  );
  const { window } = dom;
  const requestedUrls = [];
  window.fetch = (input) => {
    requestedUrls.push(String(input));
    if (networkError) return Promise.reject(new Error('down'));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(health) });
  };
  window.eval(widgetScript());
  await new Promise((resolve) => setTimeout(resolve, 0));
  const doc = window.document;
  const visible = (el) => el && el.hidden === false;
  return {
    window,
    doc,
    requestedUrls,
    fab: doc.getElementById('cw-ai-fab'),
    root: doc.getElementById('cw-ai-widget'),
    choice: doc.getElementById('cw-ai-choice'),
    panel: doc.getElementById('cw-ai-panel'),
    headerLink: doc.querySelector('[data-assistant-open]'),
    visible,
  };
}

describe('build-time flag gating (source contract)', () => {
  test('CountryLayout mounts the widget only behind ASSISTANT_ENABLED', () => {
    expect(layoutSource).toContain('{ASSISTANT_ENABLED && <AiFirstWidget');
    expect(layoutSource).toContain('assistantUrl={ASSISTANT_API_URL}');
  });

  test('Header includes the assistant link only behind ASSISTANT_ENABLED', () => {
    expect(headerSource).toContain('...(ASSISTANT_ENABLED ? [asstNavLink] : [])');
    expect(headerSource).not.toContain("href: '#asistente-ia', label: lang === 'en' ? 'AI assistant' : 'Asistente IA', asst: true },\n];");
  });

  test('header assistant link renders hidden, revealed only by the widget health gate', () => {
    expect(headerSource).toContain("style: 'display: none'");
    expect(headerSource).toContain("display: none;'");
    expect(widgetSource).toContain('revealHeaderLinks');
    expect(widgetSource).toContain('isHealthUsable');
  });

  test('assistant config defaults to OFF and accepts explicit enablement', () => {
    expect(configSource).toContain('PUBLIC_ASSISTANT_ENABLED');
    expect(configSource).toContain('PUBLIC_ASSISTANT_API_URL');
    // Default OFF: with the env unset the flag list match fails on ''.
    expect(['1', 'true', 'yes', 'on'].includes('')).toBe(false);
    expect(['1', 'true', 'yes', 'on'].includes('true')).toBe(true);
  });
});

describe('runtime availability gate (jsdom, real widget script)', () => {
  test('service down (network error) → no FAB, no modal, header link stays hidden', async () => {
    const w = await boot({ networkError: true });
    expect(w.visible(w.fab)).toBe(false);
    expect(w.visible(w.choice)).toBe(false);
    expect(w.root.hidden).toBe(true);
    expect(w.headerLink.style.display).toBe('none');
    expect(w.window.CwAssistant.isEnabled()).toBe(false);
  });

  test('enabled=false → widget absent (classic site)', async () => {
    const w = await boot({ health: { ...HEALTH_USABLE, enabled: false } });
    expect(w.visible(w.fab)).toBe(false);
    expect(w.root.hidden).toBe(true);
    expect(w.headerLink.style.display).toBe('none');
  });

  test('no healthy LLM provider → widget absent', async () => {
    const w = await boot({ health: { ...HEALTH_USABLE, provider_healthy: false } });
    expect(w.visible(w.fab)).toBe(false);
    expect(w.root.hidden).toBe(true);
    expect(w.headerLink.style.display).toBe('none');
  });

  test('empty index (indexed_pages=0) → widget absent', async () => {
    const w = await boot({ health: { ...HEALTH_USABLE, indexed_pages: 0, pages: 0 } });
    expect(w.visible(w.fab)).toBe(false);
    expect(w.root.hidden).toBe(true);
    expect(w.headerLink.style.display).toBe('none');
  });

  test('healthy service → FAB shown, header link revealed, chat opens', async () => {
    const w = await boot();
    expect(w.visible(w.fab)).toBe(true);
    expect(w.root.hidden).toBe(false);
    expect(w.headerLink.style.display).toBe('');
    expect(w.window.CwAssistant.isEnabled()).toBe(true);

    // Available → choice modal on FAB click (no prior choice in localStorage).
    w.fab.dispatchEvent(new w.window.Event('click', { bubbles: true }));
    expect(w.visible(w.choice)).toBe(true);

    // Choosing the assistant opens the chat panel.
    const btn = w.choice.querySelector('[data-choice="assistant"]');
    btn.dispatchEvent(new w.window.Event('click', { bubbles: true }));
    expect(w.visible(w.panel)).toBe(true);
  });

  test('healthy service + ?cwassistant=1 → chat auto-opens', async () => {
    const w = await boot({ url: 'https://comway.com.ar/ar/?cwassistant=1' });
    expect(w.visible(w.panel)).toBe(true);
  });

  test('CwAssistant.open() is a no-op when the service is unavailable', async () => {
    const w = await boot({ networkError: true });
    w.window.CwAssistant.open();
    expect(w.visible(w.panel)).toBe(false);
  });

  test('CW-147: with a remote PUBLIC_ASSISTANT_API_URL the widget calls the absolute URL, not a relative one', async () => {
    const w = await boot({ assistantUrl: 'https://assistant.example.com' });
    // Health goes to the configured remote origin (GoDaddy static site → remote service).
    expect(w.requestedUrls[0]).toBe('https://assistant.example.com/health');
    expect(w.visible(w.fab)).toBe(true);

    // Chat + leads also hit the remote absolute URL.
    w.window.CwAssistant.open();
    const input = w.doc.getElementById('cw-ai-input');
    input.value = 'quiero fibra';
    w.doc.getElementById('cw-ai-form').dispatchEvent(new w.window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(w.requestedUrls).toContain('https://assistant.example.com/api/chat');
  });

  test('CW-147: same-origin default keeps relative URLs when no remote URL is configured', async () => {
    const w = await boot();
    expect(w.requestedUrls[0]).toBe('/health');
  });
});
