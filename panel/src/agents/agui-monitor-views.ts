/**
 * agui-monitor-views.ts - Server-rendered pages for the AG-UI live monitor
 * (CW-134).
 *
 * aguiMonitorPage renders the live monitor shell: status bar, preset/cap
 * reference chips, empty state, connection-error box and the run surface
 * that agui-monitor-client.ts fills in. All styling comes from
 * public/css/design-tokens.css tokens (loaded by layout); the client injects
 * its component CSS built on the same tokens.
 *
 * All user-facing copy is Spanish (repo convention); code and comments are
 * English.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { backButton, escapeHtml, layout } from '../views';

interface MonitorUser {
  username: string;
  role: string;
  id?: number;
  tenant_id?: string | null;
}

/**
 * @summary Live monitor page (only rendered when the flag is ON; the client
 * re-checks /config and stays inert otherwise).
 */
export function aguiMonitorPage(user: MonitorUser): string {
  return layout('Monitor de agentes', `
    <section class="hero">
      ${backButton('/admin/agentic', 'Volver a Agentes')}
      <h1>Monitor de ejecución agentica</h1>
      <p>Secuencia en vivo de la corrida (contrato <code>agentic_events_v1</code>): plan, llamadas a tools, texto, razonamiento y cierre. Los eventos opcionales del contrato se muestran si llegan y se ignoran si no.</p>
    </section>

    <div class="card" style="display:flex;flex-wrap:wrap;gap:var(--space-2);align-items:center;justify-content:space-between;margin-bottom:var(--space-4);">
      <div style="display:flex;flex-wrap:wrap;gap:var(--space-2);align-items:center;">
        <span id="agmon-status" data-state="connecting" style="display:inline-flex;align-items:center;gap:var(--space-2);">Conectando…</span>
        <span id="agmon-runbadge" hidden></span>
      </div>
      <div id="agmon-ref" style="display:flex;flex-wrap:wrap;gap:var(--space-2);color:var(--muted);font-size:0.85rem;"></div>
    </div>

    <div id="agmon-error" class="card" hidden style="border-color:var(--danger);margin-bottom:var(--space-4);">
      <strong style="color:var(--danger-text);">No se pudo conectar al flujo de eventos.</strong>
      <p style="color:var(--muted);margin:var(--space-2) 0 0;">
        Reintentando automáticamente con espera creciente. Si persiste, verificá que el endpoint del par esté configurado (<code>agui_endpoint_url</code>) y que el flag <code>agui_live_monitor</code> siga activo.
      </p>
    </div>

    <div id="agmon-empty" class="card" style="text-align:center;padding:var(--space-12) var(--space-6);">
      <h2 style="margin-bottom:var(--space-2);">Sin ejecuciones todavía</h2>
      <p style="color:var(--muted);max-width:520px;margin:0 auto;">Cuando el runtime agentico (o el par SgChat) emita eventos, la secuencia aparece acá en tiempo real: <code>RUN_STARTED</code> → tools → texto → <code>RUN_FINISHED</code> o <code>RUN_ERROR</code>.</p>
    </div>

    <div id="agmon-run" hidden></div>

    <noscript><div class="card">Este monitor necesita JavaScript: la secuencia de eventos se renderiza en el navegador.</div></noscript>
    <script src="/agui-monitor.js" defer></script>
  `, user);
}

/**
 * @summary Page shown when the feature flag is OFF (fail-closed). No client
 * script is loaded and no config leaks: the monitor does not exist yet.
 */
export function aguiMonitorDisabledPage(user: MonitorUser): string {
  return layout('Monitor de agentes', `
    <section class="hero">
      ${backButton('/admin/agentic', 'Volver a Agentes')}
      <h1>Monitor de ejecución agentica</h1>
      <p>Consumidor en vivo de los eventos del contrato <code>agentic_events_v1</code> (baseline AG-UI + extensiones <code>agentic.*</code>).</p>
    </section>
    <div class="card" style="text-align:center;padding:var(--space-12) var(--space-6);">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:56px;height:56px;color:var(--muted);margin-bottom:var(--space-4);"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      <h2 style="margin-bottom:var(--space-2);">El monitor AG-UI está apagado.</h2>
      <p style="color:var(--muted);max-width:560px;margin:0 auto var(--space-4);">
        Es opt-in y viene desactivado: sin el flag <code>${escapeHtml('agui_live_monitor')}</code> no se abre ninguna conexión. Para prenderlo, activá el override del flag y configurá el endpoint del par (<code>agui_endpoint_url</code>); la guía está en <a href="/admin/docs/guides/AGUI_MONITOR.md">Documentación → Monitor de agentes</a>.
      </p>
    </div>
  `, user);
}
