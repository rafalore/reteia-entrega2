/**
 * home-view.ts - Vista del home agéntico (CW-138, H3).
 *
 * Ruta /admin/home (nueva: convive con el dashboard /admin, que no se toca).
 * Server-side sobre el layout del panel (ds-tokens vía var(--token), sin look
 * nuevo — paridad skill reteia-design-parity):
 *
 * - Saludo con contexto temporal (fecha/hora local del tenant, time-context).
 * - Brief proactivo del día (home-brief.ts): líneas + acciones sugeridas,
 *   regenerable a pedido.
 * - Cards por dimensión (una por tool read-only del catálogo del tenant):
 *   métrica corta, detalle, link al módulo y botón "Preguntar al asistente"
 *   que pre-carga el chat.
 * - Chat embebido: cliente SSE mínimo contra POST /admin/home/chat con
 *   estados (aceptado / planificando / usando tool X / pausado HITL / error
 *   / resultado). aria-live="polite" en el log (WCAG).
 *
 * Fail-closed coherente con el endpoint de chat (404 cuando el flag está
 * OFF): con home_agentico apagado la ruta sigue respondiendo 200 pero el
 * bloque del chat se reemplaza por un CTA al wizard de activación.
 *
 * Estados vacíos amables: sin brief del día (explica el setting OFF por
 * default y ofrece generarlo igual), sin cuentas conectadas (CTA a wizards
 * de canales), tenant sin módulos extra (las cards core siempre responden).
 * Ante un fallo de una tool (excepción incluida) la card no se omite:
 * renderiza con métrica "No disponible", así el grid es determinista
 * request a request (regresión de /admin/home en el test visual).
 *
 * Copy 100% genérico: prohibido sesgo Comway/ISP/telco (ley del owner).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { escapeHtml, layout } from '../views';
import { isHomeAgenticEnabled } from './home-feature';
import { homeToolCatalog, runHomeTool, type HomeToolResult } from './home-tools';
import { getHomeBrief, homeBriefLocalParts, homeBriefTimezone, type HomeBrief } from './home-brief';

export interface HomeCard {
  key: string;
  title: string;
  /** Métrica corta, una línea. */
  metric: string;
  /** Detalle ampliado, hasta 2 líneas. */
  lines: string[];
  /** Link al módulo correspondiente. */
  link: string;
  linkLabel: string;
  /** Pregunta que pre-carga el chat. */
  question: string;
  /** CTA alternativo cuando la dimensión está vacía (ej: sin cuentas). */
  emptyCta?: { label: string; link: string };
}

function asArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/**
 * @summary Runs a read-only home tool converting any failure into a stable
 *   null result. Core cards must always render (module doc): when the tool
 *   throws (e.g. a transient SQLite error on a freshly started server) or
 *   reports ok:false, the card renders with a "No disponible" metric instead
 *   of being omitted, so the grid stays deterministic request after request.
 */
function runHomeToolStable(
  tool: Parameters<typeof runHomeTool>[0],
  args: unknown,
  scope: string | undefined
): HomeToolResult | null {
  try {
    return runHomeTool(tool, args, { tenantId: scope });
  } catch {
    return null;
  }
}

/**
 * @summary Cards del home para un tenant: una por tool read-only de su
 *   catálogo (módulo apagado = card ausente, misma ley que el scope del chat).
 *   crear_borrador (write) no es dimensión: no tiene card.
 */
export function homeCards(tenantId: string): HomeCard[] {
  const scope = tenantId === 'default' ? undefined : tenantId;
  const toolNames = new Set(homeToolCatalog(scope).map((t) => t.name));
  const cards: HomeCard[] = [];

  if (toolNames.has('resumen_hoy')) {
    const r = runHomeToolStable('resumen_hoy', {}, scope);
    const alerts = r?.ok ? asArray(r.value.alerts) : [];
    const lines = alerts.slice(0, 2).map((a) => str(a.message) || str(a.title) || 'Alerta del panel');
    cards.push({
      key: 'resumen_hoy',
      title: 'Resumen de hoy',
      metric: !r?.ok ? 'No disponible' : alerts.length ? `${alerts.length} alerta(s)` : 'Sin alertas',
      lines,
      link: '/admin',
      linkLabel: 'Ir al panel de control',
      question: '¿Cómo viene el día? Dame un resumen de métricas, alertas y cuentas.',
    });
  }

  if (toolNames.has('estado_cuentas_redes')) {
    const r = runHomeToolStable('estado_cuentas_redes', {}, scope);
    const accounts = r?.ok ? asArray(r.value.accounts) : [];
    const okCount = accounts.filter((a) => a.status === 'ok' || a.status === 'warning').length;
    const problemas = accounts.filter((a) => a.status === 'error' || a.status === 'inactive');
    const lines = problemas.slice(0, 2).map((a) => `${str(a.name) || 'Cuenta'}: ${str(a.status) === 'error' ? 'error de conexión' : 'inactiva'}`);
    cards.push({
      key: 'estado_cuentas_redes',
      title: 'Cuentas conectadas',
      metric: !r?.ok ? 'No disponible' : accounts.length ? `${okCount}/${accounts.length} en orden` : 'Sin cuentas',
      lines,
      link: '/admin/accounts',
      linkLabel: 'Gestionar cuentas',
      question: '¿Cómo están mis cuentas de redes conectadas?',
      ...(r?.ok && accounts.length === 0
        ? { emptyCta: { label: 'Conectá tu primera cuenta', link: '/admin/wizards' } }
        : {}),
    });
  }

  if (toolNames.has('inbox_pendientes')) {
    const r = runHomeToolStable('inbox_pendientes', {}, scope);
    const pendientes = r?.ok ? Number(r.value.pendientes ?? 0) : 0;
    const noLeidos = r?.ok ? Number(r.value.no_leidos ?? 0) : 0;
    cards.push({
      key: 'inbox_pendientes',
      title: 'Bandeja de redes',
      metric: !r?.ok ? 'No disponible' : pendientes > 0 ? `${pendientes} pendiente(s)` : 'Al día',
      lines: r?.ok ? [`${noLeidos} mensaje(s) sin leer.`] : [],
      link: '/admin/social/inbox',
      linkLabel: 'Abrir la bandeja',
      question: '¿Qué mensajes tengo pendientes en la bandeja de redes?',
    });
  }

  if (toolNames.has('proximas_publicaciones')) {
    const r = runHomeToolStable('proximas_publicaciones', { limit: 5 }, scope);
    const upcoming = r?.ok ? asArray(r.value.upcoming) : [];
    const lines = upcoming.slice(0, 2).map((u) => {
      const when = str(u.scheduled_at).slice(0, 16).replace('T', ' ');
      return `${str(u.draft_title) || 'Publicación'} — ${when}`;
    });
    cards.push({
      key: 'proximas_publicaciones',
      title: 'Próximas publicaciones',
      metric: !r?.ok ? 'No disponible' : upcoming.length ? `${upcoming.length} programada(s)` : 'Nada programado',
      lines,
      link: '/admin/social/calendar',
      linkLabel: 'Abrir el calendario',
      question: '¿Qué tengo programado para publicar?',
    });
  }

  if (toolNames.has('leads_nuevos')) {
    const r = runHomeToolStable('leads_nuevos', { limit: 5 }, scope);
    const leads = r?.ok ? asArray(r.value.leads) : [];
    const lines = leads.slice(0, 2).map((l) => {
      const nombre = str(l.nombre) || 'Lead';
      return str(l.email) ? `${nombre} (${str(l.email)})` : nombre;
    });
    cards.push({
      key: 'leads_nuevos',
      title: 'Leads del CRM',
      metric: !r?.ok ? 'No disponible' : leads.length ? `${leads.length} nuevo(s)` : 'Sin leads nuevos',
      lines,
      link: '/admin/integrations/crm',
      linkLabel: 'Abrir el CRM',
      question: '¿Cuáles son los leads nuevos del CRM?',
    });
  }

  return cards;
}

function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Buen día';
  if (hour >= 12 && hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function formatLocalDate(nowMs: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(nowMs));
  } catch {
    return new Date(nowMs).toLocaleDateString('es-AR');
  }
}

function renderBriefSection(tenantId: string, nowMs: number): string {
  const brief: HomeBrief | undefined = getHomeBrief(tenantId, nowMs);
  if (!brief) {
    return `
      <section class="home-brief" data-home-brief>
        <div class="home-brief-head">
          <h2>Brief de hoy</h2>
          <form method="POST" action="/admin/home/brief/regenerate">
            <button type="submit" class="secondary">Generar brief</button>
          </form>
        </div>
        ${infoBoxHtml('info', 'Todavía no hay brief del día', 'El brief automático está apagado por default (setting <code>home_brief_enabled</code>). Podés generarlo ahora a mano o activar el brief diario desde Configuración.')}
      </section>`;
  }
  const lines = brief.lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('');
  const actions = brief.actions
    .map((a) => `<a href="${escapeHtml(a.link)}" class="button secondary">${escapeHtml(a.label)}</a>`)
    .join(' ');
  return `
    <section class="home-brief" data-home-brief>
      <div class="home-brief-head">
        <h2>Brief de hoy</h2>
        <form method="POST" action="/admin/home/brief/regenerate">
          <button type="submit" class="secondary">Regenerar brief</button>
        </form>
      </div>
      <ul class="home-brief-lines">${lines}</ul>
      <div class="home-brief-actions">${actions}</div>
    </section>`;
}

function infoBoxHtml(type: 'info' | 'tip' | 'warning' | 'success', title: string, content: string): string {
  const emoji = { info: 'ℹ️', tip: '💡', warning: '⚠️', success: '✅' }[type];
  return `<div class="info-box info-box-${type}"><strong>${emoji} ${escapeHtml(title)}</strong><div>${content}</div></div>`;
}

function renderCard(card: HomeCard): string {
  const lines = card.lines.length
    ? `<ul class="home-card-lines">${card.lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
    : '';
  const emptyCta = card.emptyCta
    ? `<a href="${escapeHtml(card.emptyCta.link)}" class="button">${escapeHtml(card.emptyCta.label)}</a>`
    : '';
  return `
    <article class="home-card" data-home-card="${escapeHtml(card.key)}">
      <h3>${escapeHtml(card.title)}</h3>
      <p class="home-card-metric">${escapeHtml(card.metric)}</p>
      ${lines}
      <div class="home-card-actions">
        <a href="${escapeHtml(card.link)}" class="button secondary">${escapeHtml(card.linkLabel)}</a>
        <button type="button" class="secondary" data-home-question="${escapeHtml(card.question)}">Preguntar al asistente</button>
      </div>
      ${emptyCta}
    </article>`;
}

const HOME_CHAT_JS = `
(function () {
  var form = document.getElementById('home-chat-form');
  var input = document.getElementById('home-chat-input');
  var log = document.getElementById('home-chat-log');
  if (!form || !input || !log) return;

  function add(role, text) {
    var d = document.createElement('div');
    d.className = 'home-msg home-msg-' + role;
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }

  // csrfMiddleware exige el double-submit cookie en mutaciones: el token vive
  // en la cookie csrf_token (legible desde JS) y viaja como header.
  function csrfToken() {
    var m = document.cookie.match(/csrf_token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  // Botones "Preguntar al asistente": pre-cargan la pregunta en el input.
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-home-question]') : null;
    if (!btn) return;
    input.value = btn.getAttribute('data-home-question') || '';
    input.focus();
    var chat = document.getElementById('home-chat');
    if (chat && chat.scrollIntoView) chat.scrollIntoView({ behavior: 'smooth' });
  });

  form.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var msg = input.value.trim();
    if (!msg) return;
    add('user', msg);
    input.value = '';
    var statusMsg = add('status', 'Enviando…');
    function status(text) { statusMsg.textContent = text; log.scrollTop = log.scrollHeight; }
    try {
      var res = await fetch('/admin/home/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken() },
        body: JSON.stringify({ message: msg })
      });
      if (res.status === 404) { status('El módulo del home agéntico no está habilitado.'); return; }
      if (res.status === 429) { status('Llegaste al límite de corridas por hora; probá de nuevo más tarde.'); return; }
      if (!res.ok || !res.body) { status('No se pudo enviar el mensaje (HTTP ' + res.status + ').'); return; }
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var finalText = '';
      for (;;) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        var idx;
        while ((idx = buffer.indexOf('\\n\\n')) >= 0) {
          var raw = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (raw.indexOf('data: ') !== 0) continue;
          var parsed;
          try { parsed = JSON.parse(raw.slice(6)); } catch (err) { continue; }
          if (parsed.type === 'RUN_ACCEPTED') status('Corrida aceptada: planificando…');
          else if (parsed.type === 'agentic.node_started') status('Ejecutando el paso «' + (parsed.node_id || '') + '»…');
          else if (parsed.type === 'TOOL_CALL_START') status('Usando la herramienta «' + (parsed.toolCallName || '') + '»…');
          else if (parsed.type === 'agentic.abstain') {
            if (parsed.reason === 'approval_required') status('Pausado: quedó una propuesta esperando tu aprobación en la bandeja /admin/agentic/approvals.');
            else status('El asistente frenó (' + (parsed.reason || 'sin motivo') + ').');
          } else if (parsed.type === 'RUN_ERROR') {
            status('Error: ' + (parsed.error || 'desconocido'));
          } else if (parsed.type === 'RUN_RESULT') {
            finalText = parsed.text || '';
            status(finalText || 'Listo.');
          }
        }
      }
      if (!finalText) status('Corrida terminada. Si quedó una propuesta, aprobala en la bandeja.');
    } catch (err) {
      status('Error de conexión: ' + (err && err.message ? err.message : err));
    }
  });
})();
`;

function homeCss(): string {
  return `
    .home-hero { padding-bottom: 8px; }
    .home-hero .home-date { color: var(--muted, #94a3b8); margin: 4px 0 0; text-transform: capitalize; }
    .home-brief { background: var(--card-bg, #0f172a); border: 1px solid var(--border, #1e293b); border-radius: 12px; padding: 18px; margin: 16px 0; }
    .home-brief-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .home-brief-head h2 { margin: 0; }
    .home-brief-lines { margin: 12px 0; padding-left: 18px; }
    .home-brief-lines li { margin-bottom: 6px; }
    .home-brief-actions { display: flex; gap: 10px; flex-wrap: wrap; }
    .home-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; margin: 16px 0; }
    .home-card { background: var(--card-bg, #0f172a); border: 1px solid var(--border, #1e293b); border-radius: 12px; padding: 18px; display: flex; flex-direction: column; gap: 8px; }
    .home-card h3 { margin: 0; font-size: 1rem; }
    .home-card-metric { margin: 0; font-size: 1.25rem; font-weight: 600; color: var(--cyan, #06b6d4); }
    .home-card-lines { margin: 0; padding-left: 18px; color: var(--muted, #94a3b8); font-size: 0.9rem; }
    .home-card-lines li { margin-bottom: 4px; }
    .home-card-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; }
    .home-chat { background: var(--card-bg, #0f172a); border: 1px solid var(--border, #1e293b); border-radius: 12px; padding: 18px; margin: 16px 0; }
    .home-chat h2 { margin-top: 0; }
    .home-chat-log { min-height: 80px; max-height: 320px; overflow-y: auto; background: var(--bg, #020617); border: 1px solid var(--border, #1e293b); border-radius: 8px; padding: 12px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 8px; }
    .home-msg { padding: 8px 12px; border-radius: 8px; max-width: 90%; font-size: 0.95rem; white-space: pre-wrap; }
    .home-msg-user { align-self: flex-end; background: rgba(6,182,212,0.15); border: 1px solid var(--cyan, #06b6d4); }
    .home-msg-status { align-self: flex-start; background: rgba(255,255,255,0.04); border: 1px dashed var(--border, #1e293b); color: var(--muted, #94a3b8); }
    .home-chat-row { display: flex; gap: 10px; }
    .home-chat-row input { flex: 1; }
  `;
}

/**
 * @summary Renderiza la página completa del home agéntico para un tenant.
 * @description Fail-closed: con el flag OFF la página sigue respondiendo
 *   (200) pero el cuerpo es un CTA al wizard de activación, coherente con el
 *   404 del endpoint de chat.
 */
export function renderHomePage(
  tenantId: string,
  opts: { user?: { username: string; role: string; id?: number; tenant_id?: string | null }; nowMs?: number } = {}
): string {
  const nowMs = opts.nowMs ?? Date.now();
  const user = opts.user;
  const timeZone = homeBriefTimezone();
  const { hour } = homeBriefLocalParts(nowMs, timeZone);
  const greeting = greetingFor(hour);
  const dateStr = formatLocalDate(nowMs, timeZone);
  const who = user?.username ? `, ${user.username}` : '';

  let content = `<style>${homeCss()}</style>`;
  content += `
    <section class="hero home-hero">
      <h1>${greeting}${escapeHtml(who)}</h1>
      <p class="home-date">${escapeHtml(dateStr)} · ${escapeHtml(timeZone.replace(/_/g, ' '))}</p>
    </section>`;

  if (!isHomeAgenticEnabled(tenantId)) {
    content += `
      ${infoBoxHtml('info', 'El home agéntico está apagado', `
        <p>Es un módulo opt-in: todo sigue funcionando igual sin él. Si querés un home con asistente, brief diario y accesos rápidos a tus módulos, activalo con el asistente de configuración (queda todo andando al terminar).</p>
        <p><a href="/admin/wizard/home-agentico" class="button">Activar el home agéntico</a></p>
      `)}`;
    return layout('Home agéntico', content, user);
  }

  content += renderBriefSection(tenantId, nowMs);

  const cards = homeCards(tenantId);
  content += `<div class="home-grid">${cards.map(renderCard).join('')}</div>`;

  content += `
    <section class="home-chat" id="home-chat">
      <h2>Asistente</h2>
      <p class="home-date">Preguntale por tus métricas, la bandeja, el calendario o los leads. Las propuestas de escritura frenan en la bandeja de aprobaciones: nada se aplica solo.</p>
      <div id="home-chat-log" class="home-chat-log" aria-live="polite" aria-label="Respuestas del asistente"></div>
      <form id="home-chat-form">
        <label for="home-chat-input" class="home-date">Escribile al asistente</label>
        <div class="home-chat-row">
          <input id="home-chat-input" name="message" type="text" maxlength="4000" autocomplete="off" placeholder="Ej: ¿cómo viene el día?">
          <button type="submit">Enviar</button>
        </div>
      </form>
    </section>
    <script>${HOME_CHAT_JS}</script>`;

  return layout('Home agéntico', content, user);
}
