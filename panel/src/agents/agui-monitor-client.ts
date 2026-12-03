/**
 * agui-monitor-client.ts - Browser client for the AG-UI live monitor (CW-134).
 *
 * Bundled to public/agui-monitor.js (IIFE, no dependencies) and loaded with
 * defer by aguiMonitorPage. Flow:
 *
 *   1. GET /admin/agentic/monitor/config -> if the flag is OFF, render the
 *      disabled state and stop (fail-closed: no connection is ever opened).
 *   2. Open an EventSource against the same-origin SSE re-stream
 *      (/admin/agentic/monitor/stream) and feed every line through the pure
 *      parser/reducer from agui-events.ts.
 *   3. Render the run surface with DOM APIs + textContent (no innerHTML with
 *      event data). Unknown event types are skipped by the reducer; broken
 *      payloads are skipped by the parser. Never crash.
 *   4. On disconnect: controlled error state + reconnect with exponential
 *      backoff. A run stuck in 'running' past the stale timeout is shown as
 *      'interrumpido'.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  applyAguiEvent,
  createRunState,
  markRunInterruptedIfStale,
  parseAguiEventLine,
  type AguiRunState,
} from './agui-events';

const STATUS_LABELS: Record<string, string> = {
  connecting: 'Conectando…',
  connected: 'Conectado',
  reconnecting: 'Reconectando…',
  error: 'Error de conexión',
  disabled: 'Monitor apagado',
};

const RUN_LABELS: Record<AguiRunState['status'], string> = {
  idle: 'Inactivo',
  running: 'En curso',
  finished: 'Finalizado',
  error: 'Error',
  interrupted: 'Interrumpido',
};

const BACKOFF_DELAYS = [1000, 2000, 4000, 8000, 16000, 30000];
const STALE_CHECK_MS = 5000;

const els = {
  status: document.getElementById('agmon-status'),
  runBadge: document.getElementById('agmon-runbadge'),
  ref: document.getElementById('agmon-ref'),
  error: document.getElementById('agmon-error') as HTMLElement | null,
  empty: document.getElementById('agmon-empty') as HTMLElement | null,
  run: document.getElementById('agmon-run') as HTMLElement | null,
};

let state: AguiRunState = createRunState();
let source: EventSource | null = null;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function setStatus(kind: keyof typeof STATUS_LABELS): void {
  if (!els.status) return;
  els.status.dataset.state = kind;
  els.status.textContent = STATUS_LABELS[kind];
}

function showError(show: boolean): void {
  if (els.error) els.error.hidden = !show;
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(className: string, text: string): HTMLElement {
  return el('span', `agmon-chip ${className}`, text);
}

function renderRef(config: any): void {
  if (!els.ref || !config) return;
  els.ref.textContent = '';
  const caps = config.hardCaps;
  if (caps) {
    els.ref.append(
      chip('agmon-chip-muted', `Tope: ${caps.maxSteps} pasos · ${caps.budgetLlmCalls} LLM · ${caps.budgetToolCalls} tools · ${caps.latencyS}s · ${(caps.tokens / 1000).toFixed(0)}k tokens`)
    );
  }
  for (const preset of config.presets ?? []) {
    els.ref.append(chip('agmon-chip-muted', `Preset ${preset.label}: ${preset.summary}`));
  }
}

function renderRun(): void {
  if (!els.run || !els.empty || !els.runBadge) return;
  const hasActivity = state.eventCount > 0;
  els.empty.hidden = hasActivity;
  els.run.hidden = !hasActivity;
  els.runBadge.hidden = !hasActivity;
  els.run.textContent = '';
  els.runBadge.textContent = '';
  if (!hasActivity) return;

  els.runBadge.append(chip(`agmon-chip-${state.status}`, RUN_LABELS[state.status]));
  if (state.runId) els.runBadge.append(chip('agmon-chip-muted', `run ${state.runId.slice(0, 8)}`));

  if (state.status === 'error' && state.error) {
    const box = el('div', 'agmon-banner agmon-banner-error');
    box.append(el('strong', '', 'La corrida terminó con error.'));
    box.append(el('p', 'agmon-pre', state.error));
    els.run.append(box);
  }
  if (state.status === 'interrupted') {
    const box = el('div', 'agmon-banner agmon-banner-warn');
    box.append(el('strong', '', 'Corrida interrumpida.'));
    box.append(el('p', '', 'Arrancó con RUN_STARTED pero no llegó un evento de cierre dentro del tiempo esperado.'));
    els.run.append(box);
  }

  if (state.plan) {
    const details = el('details', 'agmon-card') as HTMLDetailsElement;
    details.open = true;
    const summary = el('summary', 'agmon-card-title');
    summary.append(el('span', '', `Plan (${state.plan.steps.length} pasos)`));
    if (state.plan.difficultyTier) summary.append(chip('agmon-chip-muted', state.plan.difficultyTier));
    details.append(summary);
    const list = el('ol', 'agmon-steps');
    for (const step of state.plan.steps) {
      const item = el('li', '', '');
      item.append(el('span', 'agmon-step-title', step.title));
      const meta: string[] = [];
      if (step.toolHint) meta.push(`tool: ${step.toolHint}`);
      if (step.dependsOn.length > 0) meta.push(`depende de: ${step.dependsOn.join(', ')}`);
      if (meta.length > 0) item.append(el('span', 'agmon-muted', meta.join(' · ')));
      list.append(item);
    }
    details.append(list);
    els.run.append(details);
  }

  if (state.toolCalls.length > 0) {
    const card = el('div', 'agmon-card');
    card.append(el('div', 'agmon-card-title', `Llamadas a tools (${state.toolCalls.length})`));
    for (const tc of state.toolCalls) {
      const row = el('div', 'agmon-tool');
      row.append(chip(`agmon-chip-${tc.status === 'done' ? 'finished' : tc.status === 'error' ? 'error' : 'running'}`, tc.status === 'done' ? 'ok' : tc.status === 'error' ? 'falló' : 'corriendo'));
      row.append(el('code', 'agmon-mono', tc.name));
      if (tc.args) row.append(el('pre', 'agmon-pre', tc.args));
      if (tc.result) row.append(el('pre', 'agmon-pre agmon-pre-result', tc.result));
      card.append(row);
    }
    els.run.append(card);
  }

  const feedEntries: HTMLElement[] = [];
  for (const ab of state.abstains) {
    const conf = ab.confidence === null ? '?' : ab.confidence.toFixed(2);
    const thr = ab.threshold === null ? '?' : ab.threshold.toFixed(2);
    feedEntries.push(chip('agmon-chip-error', `Abstención (confianza ${conf} < umbral ${thr}) → ${ab.escalateTo}`));
  }
  for (const rp of state.replans) {
    feedEntries.push(chip('agmon-chip-warn', `Replán intento ${rp.attempt}: ${rp.delta || '(sin detalle)'}`));
  }
  for (const rf of state.reflects) {
    const kappa = rf.cohensKappa === null ? '' : ` · kappa ${rf.cohensKappa.toFixed(2)}`;
    const reasons = rf.reasons.length > 0 ? ` — ${rf.reasons.join('; ')}` : '';
    feedEntries.push(chip('agmon-chip-muted', `Reflexión: ${rf.verdict}${kappa}${reasons}`));
  }
  for (const ho of state.handoffs) {
    feedEntries.push(chip('agmon-chip-muted', `Handoff: ${ho.from || '?'} → ${ho.to || '?'}${ho.reason ? ` (${ho.reason})` : ''}`));
  }
  if (state.team) {
    feedEntries.push(chip('agmon-chip-muted', `Equipo ${state.team.teamId}: ${state.team.members.join(', ') || 'sin miembros'}`));
  }
  if (state.synthesis) {
    const n = state.synthesis.selfConsistencyN === null ? '' : ` · consistencia n=${state.synthesis.selfConsistencyN}`;
    const refs = state.synthesis.artifactRefs.length > 0 ? ` · artefactos: ${state.synthesis.artifactRefs.join(', ')}` : '';
    feedEntries.push(chip('agmon-chip-muted', `Síntesis${n}${refs}`));
  }
  if (feedEntries.length > 0) {
    const card = el('div', 'agmon-card');
    card.append(el('div', 'agmon-card-title', 'Eventos del contrato'));
    const feed = el('div', 'agmon-feed');
    for (const entry of feedEntries) feed.append(entry);
    card.append(feed);
    els.run.append(card);
  }

  if (state.reasoning) {
    const details = el('details', 'agmon-card');
    const summary = el('summary', 'agmon-card-title', 'Razonamiento');
    details.append(summary, el('pre', 'agmon-pre', state.reasoning));
    els.run.append(details);
  }

  if (state.text) {
    const card = el('div', 'agmon-card');
    card.append(el('div', 'agmon-card-title', 'Respuesta'));
    card.append(el('p', 'agmon-text', state.text));
    els.run.append(card);
  }
}

function handlePayload(payload: string): void {
  const event = parseAguiEventLine(payload);
  if (!event) return; // broken line or heartbeat: skip, never crash
  applyAguiEvent(state, event);
  renderRun();
}

function connect(streamUrl: string): void {
  setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
  showError(attempt > 0);
  source = new EventSource(streamUrl);
  source.onopen = () => {
    attempt = 0;
    setStatus('connected');
    showError(false);
  };
  source.onmessage = (ev) => handlePayload(ev.data);
  source.onerror = () => {
    source?.close();
    source = null;
    const delay = BACKOFF_DELAYS[Math.min(attempt, BACKOFF_DELAYS.length - 1)] + Math.floor(Math.random() * 300);
    attempt += 1;
    setStatus('error');
    showError(true);
    retryTimer = setTimeout(() => connect(streamUrl), delay);
  };
}

async function boot(): Promise<void> {
  if (!els.status || !els.run) return;
  try {
    const res = await fetch('/admin/agentic/monitor/config', { headers: { accept: 'application/json' } });
    if (!res.ok) {
      setStatus('disabled');
      if (els.empty) {
        els.empty.hidden = false;
        els.empty.querySelector('p')!.textContent = 'El monitor AG-UI está apagado (flag agui_live_monitor sin activar). No se abre ninguna conexión hasta que se active de forma explícita.';
      }
      return;
    }
    const config = await res.json();
    if (config.enabled !== true || typeof config.streamUrl !== 'string') {
      setStatus('disabled');
      return;
    }
    renderRef(config);
    connect(config.streamUrl);
    setInterval(() => {
      if (markRunInterruptedIfStale(state)) renderRun();
    }, STALE_CHECK_MS);
  } catch {
    // Config fetch failed (auth expired, network): controlled error state.
    setStatus('error');
    showError(true);
  }
}

function injectCss(): void {
  const style = document.createElement('style');
  style.textContent = `
    #agmon-status[data-state="connecting"], #agmon-status[data-state="reconnecting"] { color: var(--warning); }
    #agmon-status[data-state="connected"] { color: var(--success-text); }
    #agmon-status[data-state="error"] { color: var(--danger-text); }
    #agmon-status[data-state="disabled"] { color: var(--muted); }
    .agmon-chip { display:inline-flex; align-items:center; gap:4px; padding:2px var(--space-2); border-radius:var(--radius-chip); font-size:0.78rem; font-weight:600; border:1px solid var(--border); background:var(--bg2); color:var(--muted); }
    .agmon-chip-running { color:var(--brand-primary); border-color:var(--brand-primary); }
    .agmon-chip-finished { color:var(--success-text); border-color:var(--success); background:var(--success-bg); }
    .agmon-chip-error { color:var(--danger-text); border-color:var(--danger); background:var(--danger-bg); }
    .agmon-chip-warn { color:var(--warning); }
    .agmon-card { background:var(--card); border:1px solid var(--border); border-radius:var(--radius-card); box-shadow:var(--shadow-card); padding:var(--space-4); margin-bottom:var(--space-4); }
    .agmon-card-title { font-family:var(--font-heading); font-weight:700; margin-bottom:var(--space-3); display:flex; gap:var(--space-2); align-items:center; flex-wrap:wrap; }
    .agmon-steps { margin:0; padding-left:var(--space-6); display:grid; gap:var(--space-2); }
    .agmon-step-title { display:block; font-weight:600; }
    .agmon-muted { color:var(--muted); font-size:0.82rem; }
    .agmon-tool { display:grid; gap:var(--space-2); padding:var(--space-2) 0; border-top:1px solid var(--border); }
    .agmon-tool:first-of-type { border-top:0; }
    .agmon-mono { font-family:var(--font-mono); font-size:0.85rem; color:var(--text); }
    .agmon-pre { margin:0; font-family:var(--font-mono); font-size:0.8rem; color:var(--muted); background:var(--bg2); border-radius:var(--radius-btn); padding:var(--space-2) var(--space-3); white-space:pre-wrap; word-break:break-word; max-height:180px; overflow:auto; }
    .agmon-pre-result { color:var(--success-text); }
    .agmon-feed { display:flex; flex-wrap:wrap; gap:var(--space-2); }
    .agmon-text { white-space:pre-wrap; line-height:1.6; margin:0; }
    .agmon-banner { border-radius:var(--radius-card); padding:var(--space-4); margin-bottom:var(--space-4); display:grid; gap:var(--space-2); }
    .agmon-banner-error { background:var(--danger-bg); color:var(--danger-text); }
    .agmon-banner-warn { background:var(--warning); color:var(--on-accent); opacity:0.92; }
  `;
  document.head.append(style);
}

if (typeof document !== 'undefined') {
  injectCss();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void boot());
  } else {
    void boot();
  }
}
