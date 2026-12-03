#!/usr/bin/env bun
/**
 * scripts/verify-assistant-e2e.mjs — GoDaddy-simulation E2E check (CW-147).
 *
 * Verifies the full public circuit against a STATICALLY SERVED build of the
 * site (like GoDaddy shared hosting) talking to a REMOTE assistant service:
 *
 *   1. The served HTML carries data-assistant-url=<service> (absolute URL).
 *   2. The widget health-gates on GET <service>/health (remote, not relative).
 *   3. With a usable service the FAB appears and a chat message gets an answer.
 *
 * Usage:
 *   bun scripts/verify-assistant-e2e.mjs \
 *     --site http://127.0.0.1:8090/ar/ \
 *     --service http://127.0.0.1:4323
 *
 * Exits non-zero on any failed check. No secrets involved; jsdom acts as the
 * browser (Playwright-equivalent available in this repo).
 */
import { JSDOM } from 'jsdom';

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const SITE_URL = arg('site', 'http://127.0.0.1:8090/ar/');
const SERVICE_URL = arg('service', 'http://127.0.0.1:4323').replace(/\/+$/, '');

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

const pageRes = await fetch(SITE_URL);
const html = await pageRes.text();
check('static site serves the page', pageRes.ok, `${SITE_URL} → HTTP ${pageRes.status}`);

const dom = new JSDOM(html, { url: SITE_URL, runScripts: 'outside-only', pretendToBeVisual: true });
const { window } = dom;

// Bridge jsdom fetch to the real network so the widget hits the actual service.
const requestedUrls = [];
window.fetch = (input, init) => {
  requestedUrls.push(String(input));
  return fetch(input, init);
};

const root = window.document.getElementById('cw-ai-widget');
check('widget ships in the HTML (build flag ON)', !!root);
check(
  'data-assistant-url is the configured remote URL (absolute, not relative)',
  root?.getAttribute('data-assistant-url') === SERVICE_URL,
  root?.getAttribute('data-assistant-url') || '<missing>',
);

const inlineScript = [...window.document.querySelectorAll('script')]
  .map((s) => s.textContent || '')
  .find((body) => body.includes('cw-ai-widget'));
check('widget inline script present in served HTML', !!inlineScript);

if (inlineScript) {
  window.eval(inlineScript);
  await new Promise((r) => setTimeout(r, 300));

  const healthUrl = requestedUrls.find((u) => u.endsWith('/health'));
  check('widget health-gates on the remote service URL', healthUrl === `${SERVICE_URL}/health`, healthUrl || '<no /health call>');

  const fab = window.document.getElementById('cw-ai-fab');
  const usable = window.CwAssistant && window.CwAssistant.isEnabled();
  check('service usable → FAB shown + CwAssistant enabled', !!fab && fab.hidden === false && usable === true);

  if (usable) {
    window.CwAssistant.open();
    const input = window.document.getElementById('cw-ai-input');
    input.value = 'quiero fibra para mi empresa';
    window.document.getElementById('cw-ai-form')
      .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 30000)); // LLM call can be slow
    const chatUrl = requestedUrls.find((u) => u.endsWith('/api/chat'));
    check('chat POST goes to the remote service URL', chatUrl === `${SERVICE_URL}/api/chat`, chatUrl || '<no /api/chat call>');
    const botReplies = window.document.querySelectorAll('.cw-ai-msg-bot');
    check('chat answer rendered in the widget', botReplies.length > 0);
  }
}

// CORS pinning on the live service (what a browser would enforce).
for (const [origin, shouldAllow] of [
  ['https://comway.com.ar', true],
  ['https://www.comway.com.ar', true],
  ['https://evil.example', false],
]) {
  const cors = await fetch(`${SERVICE_URL}/health`, { headers: { Origin: origin } });
  const acao = cors.headers.get('access-control-allow-origin');
  check(`CORS ${origin} ${shouldAllow ? 'allowed' : 'denied'}`, shouldAllow ? acao === origin : acao === null, `ACAO=${acao}`);
}

console.log(failures === 0 ? '\nE2E OK' : `\nE2E FAILED (${failures} check(s))`);
process.exit(failures === 0 ? 0 : 1);
