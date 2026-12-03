/**
 * Interactive product tour for first-time users.
 * Self-contained frontend module with no external dependencies.
 */

export type TourStepPosition = 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface TourStepAction {
  label: string;
  href?: string;
  click?: string;
}

export interface TourStep {
  target: string;
  title: string;
  content: string;
  position?: TourStepPosition;
  action?: TourStepAction;
}

export type TourLocale = 'es' | 'en';

export const tourI18n: Record<TourLocale, { next: string; prev: string; skip: string; finish: string; restart: string; step: string }> = {
  es: {
    next: 'Siguiente',
    prev: 'Anterior',
    skip: 'Omitir',
    finish: 'Finalizar',
    restart: 'Reiniciar recorrido',
    step: 'Paso',
  },
  en: {
    next: 'Next',
    prev: 'Previous',
    skip: 'Skip',
    finish: 'Finish',
    restart: 'Restart tour',
    step: 'Step',
  },
};

function makeDefaultSteps(locale: TourLocale): TourStep[] {
  const isEs = locale === 'es';
  return [
    {
      target: 'body',
      title: isEs ? 'Bienvenido a Reteia' : 'Welcome to Reteia',
      content: isEs
        ? 'Este panel te ayuda a generar contenido, publicar en redes y analizar resultados desde un solo lugar.'
        : 'This panel helps you generate content, publish to social networks, and analyze results from one place.',
      position: 'center',
      action: { label: isEs ? 'Empezar recorrido' : 'Start tour', click: 'window.tourNext()' },
    },
    {
      target: '#sidebar',
      title: isEs ? 'Menú lateral' : 'Sidebar',
      content: isEs
        ? 'Navegá entre generación de contenido, calendario, revisión, analytics y configuración.'
        : 'Navigate between content generation, calendar, review, analytics, and settings.',
      position: 'right',
    },
    {
      target: 'a[href="/admin/generate"]',
      title: isEs ? 'Compositor de contenido' : 'Content composer',
      content: isEs
        ? 'Generá posts, artículos y packs adaptados a cada red social con ayuda de IA.'
        : 'Generate posts, articles, and packs adapted to each social network with AI help.',
      position: 'right',
      action: { label: isEs ? 'Probar generar' : 'Try generating', href: '/admin/generate' },
    },
    {
      target: 'a[href="/admin/social-calendar"]',
      title: isEs ? 'Calendario social' : 'Social calendar',
      content: isEs
        ? 'Visualizá y programá tus publicaciones en una vista de calendario.'
        : 'View and schedule your publications in a calendar view.',
      position: 'right',
    },
    {
      target: 'a[href="/admin/review"]',
      title: isEs ? 'Revisión y aprobación' : 'Review and approval',
      content: isEs
        ? 'Revisá, editá y aprobá borradores antes de publicar.'
        : 'Review, edit, and approve drafts before publishing.',
      position: 'right',
    },
    {
      target: 'a[href="/admin/analytics"]',
      title: isEs ? 'Analytics' : 'Analytics',
      content: isEs
        ? 'Analizá el rendimiento de tus publicaciones y detectá oportunidades.'
        : 'Analyze your publications performance and spot opportunities.',
      position: 'right',
    },
    {
      target: '.topbar-help-btn',
      title: isEs ? 'Centro de ayuda' : 'Help center',
      content: isEs
        ? 'Encontrá guías, checklists y documentación. Podés reiniciar este recorrido cuando quieras.'
        : 'Find guides, checklists, and documentation. You can restart this tour anytime.',
      position: 'bottom',
      action: { label: isEs ? 'Ir a ayuda' : 'Go to help', href: '/admin/help' },
    },
  ];
}

export const defaultTourStepsEs: TourStep[] = makeDefaultSteps('es');
export const defaultTourStepsEn: TourStep[] = makeDefaultSteps('en');

export function getDefaultTourSteps(locale: TourLocale = 'es'): TourStep[] {
  return locale === 'en' ? defaultTourStepsEn : defaultTourStepsEs;
}

/**
 * app_settings key used to store a custom tour-steps JSON payload.
 * When the setting is missing or invalid the default steps are used.
 */
export const TOUR_STEPS_SETTING_KEY = 'tour_steps';

function isValidTourStepPosition(value: unknown): value is TourStepPosition {
  return typeof value === 'string' && ['top', 'bottom', 'left', 'right', 'center'].includes(value);
}

function isValidTourStepAction(value: unknown): value is TourStepAction {
  if (!value || typeof value !== 'object') return false;
  const a = value as Record<string, unknown>;
  return typeof a.label === 'string' && (a.href === undefined || typeof a.href === 'string') && (a.click === undefined || typeof a.click === 'string');
}

function isValidTourStep(value: unknown): value is TourStep {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.target === 'string' &&
    typeof s.title === 'string' &&
    typeof s.content === 'string' &&
    (s.position === undefined || isValidTourStepPosition(s.position)) &&
    (s.action === undefined || isValidTourStepAction(s.action))
  );
}

/**
 * Parse a raw JSON string from app_settings into validated TourStep objects.
 * Returns null when the input is empty or invalid so callers can fall back
 * to the default step definitions.
 */
export function parseTourSteps(raw: string | null | undefined): TourStep[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every(isValidTourStep)) {
      return parsed;
    }
  } catch {
    // ignore malformed JSON
  }
  return null;
}

/**
 * Load tour steps from an optional app_settings payload, falling back to
 * the built-in defaults for the requested locale.
 */
export function loadTourSteps(raw: string | null | undefined, locale: TourLocale = 'es'): TourStep[] {
  return parseTourSteps(raw) || getDefaultTourSteps(locale);
}

export interface StartTourOptions {
  locale?: TourLocale;
  autoStart?: boolean;
}

/**
 * Escape HTML to safely render user-provided content.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Render the inner HTML of a single tooltip. Exported so tests can verify
 * step rendering without needing a browser DOM.
 */
export function renderTourStepHtml(
  step: TourStep,
  index: number,
  total: number,
  locale: TourLocale,
  isMobile: boolean
): string {
  const t = tourI18n[locale];
  const prevBtn = `<button type="button" class="tour-btn tour-btn-secondary tour-prev" ${index === 0 ? 'disabled' : ''}>${escapeHtml(t.prev)}</button>`;
  const nextLabel = index === total - 1 ? t.finish : t.next;
  const skipBtn = index === total - 1 ? '' : `<button type="button" class="tour-btn tour-btn-text tour-skip">${escapeHtml(t.skip)}</button>`;
  const actionBtn = step.action
    ? step.action.href
      ? `<a href="${escapeHtml(step.action.href)}" class="tour-btn tour-btn-primary tour-action">${escapeHtml(step.action.label)}</a>`
      : `<button type="button" class="tour-btn tour-btn-primary tour-action" data-tour-action="${escapeHtml(step.action.click || '')}">${escapeHtml(step.action.label)}</button>`
    : '';
  const progress = `<div class="tour-progress" role="group" aria-label="${escapeHtml(t.step)} ${index + 1} ${t.step === 'Paso' ? 'de' : 'of'} ${total}">${Array.from({ length: total })
    .map((_, i) => `<span class="tour-dot ${i === index ? 'active' : ''}"></span>`)
    .join('')}</div>`;
  const compactClass = isMobile ? 'tour-tooltip-compact' : '';

  return `
    <div class="tour-tooltip ${compactClass}" data-tour-step="${index}">
      <div class="tour-header">
        <h2 class="tour-title" id="tour-title">${escapeHtml(step.title)}</h2>
        <button type="button" class="tour-close" aria-label="${escapeHtml(t.skip)}">×</button>
      </div>
      <div class="tour-body">
        <p>${escapeHtml(step.content)}</p>
        ${actionBtn ? `<div class="tour-action">${actionBtn}</div>` : ''}
      </div>
      <div class="tour-footer">
        ${progress}
        <div class="tour-nav">
          ${skipBtn}
          ${prevBtn}
          <button type="button" class="tour-btn tour-btn-primary tour-next">${escapeHtml(nextLabel)}</button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Render the static overlay markup and CSS used by the tour.
 */
export function buildTourOverlayHtml(): string {
  return `
    <div id="tour-overlay" class="tour-overlay" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-label="Recorrido guiado" hidden>
      <div class="tour-backdrop"></div>
      <div class="tour-highlight" id="tour-highlight"></div>
      <div class="tour-tooltip-wrap" id="tour-tooltip-wrap"></div>
    </div>
    <style>
      .tour-overlay { position: fixed; inset: 0; z-index: 10000; }
      .tour-overlay[hidden] { display: none; }
      .tour-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,0.55); }
      .tour-highlight { position: absolute; border: 2px solid var(--cyan, #00f0ff); border-radius: 12px; box-shadow: 0 0 0 9999px rgba(0,0,0,0.55); transition: all 0.3s ease; pointer-events: none; z-index: 1; }
      .tour-tooltip-wrap { position: absolute; z-index: 2; }
      .tour-tooltip { background: var(--card, #0F172A); color: var(--text, #F8FAFC); border: 1px solid var(--border, rgba(255,255,255,0.1)); border-radius: 16px; padding: 18px; width: 360px; max-width: calc(100vw - 32px); box-shadow: 0 20px 40px rgba(0,0,0,0.4); }
      .tour-tooltip-compact { width: min(320px, calc(100vw - 24px)); padding: 14px; }
      .tour-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
      .tour-title { margin: 0; font-size: 1.05rem; font-weight: 700; color: var(--cyan, #00f0ff); }
      .tour-close { background: transparent; border: none; color: var(--muted, #94a3b8); font-size: 1.4rem; line-height: 1; cursor: pointer; padding: 0; width: 28px; height: 28px; border-radius: 6px; }
      .tour-close:hover { background: var(--cyan-soft, rgba(0,240,255,0.1)); color: var(--text, #F8FAFC); }
      .tour-body p { margin: 0 0 12px; line-height: 1.55; font-size: 0.95rem; }
      .tour-action { margin-bottom: 12px; }
      .tour-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px; }
      .tour-progress { display: flex; gap: 6px; }
      .tour-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--border, #334155); }
      .tour-dot.active { background: var(--cyan, #00f0ff); }
      .tour-nav { display: flex; gap: 8px; }
      .tour-btn { border: none; border-radius: 8px; padding: 8px 14px; font-size: 0.9rem; font-weight: 600; cursor: pointer; font-family: inherit; }
      .tour-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .tour-btn-primary { background: linear-gradient(135deg, var(--cyan, #00f0ff), #2563EB); color: #fff; }
      .tour-btn-secondary { background: var(--bg2, #1e293b); color: var(--text, #F8FAFC); border: 1px solid var(--border, #334155); }
      .tour-btn-text { background: transparent; color: var(--muted, #94a3b8); }
      .tour-btn-text:hover { color: var(--text, #F8FAFC); }
      @media (max-width: 768px) {
        .tour-tooltip { left: 50% !important; right: auto !important; top: auto !important; bottom: 24px !important; transform: translateX(-50%); width: min(320px, calc(100vw - 24px)); }
        .tour-highlight { border-radius: 8px; }
        .tour-footer { flex-direction: column; align-items: stretch; }
        .tour-nav { justify-content: flex-end; }
      }
    </style>
  `;
}

interface TourState {
  steps: TourStep[];
  index: number;
  locale: TourLocale;
  onComplete?: () => void;
  overlay?: HTMLElement;
  highlight?: HTMLElement;
  tooltipWrap?: HTMLElement;
}

let state: TourState | null = null;

function getElement(selector: string): Element | null {
  if (typeof document === 'undefined') return null;
  if (selector === 'body' || selector === 'html') return document.body;
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

function isMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= 768;
}

function positionHighlight(target: Element): void {
  if (!state?.highlight) return;
  const rect = target.getBoundingClientRect();
  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  const scrollLeft = window.scrollX || document.documentElement.scrollLeft;
  state.highlight.style.left = `${rect.left + scrollLeft - 4}px`;
  state.highlight.style.top = `${rect.top + scrollTop - 4}px`;
  state.highlight.style.width = `${rect.width + 8}px`;
  state.highlight.style.height = `${rect.height + 8}px`;
}

function positionTooltip(target: Element, step: TourStep): void {
  if (!state?.tooltipWrap) return;
  const isMob = isMobile();
  const tooltip = state.tooltipWrap.firstElementChild as HTMLElement | null;
  if (!tooltip) return;

  if (isMob || step.position === 'center') {
    tooltip.style.position = 'fixed';
    tooltip.style.left = '50%';
    tooltip.style.top = step.position === 'center' ? '50%' : 'auto';
    tooltip.style.bottom = step.position === 'center' ? 'auto' : '24px';
    tooltip.style.transform = step.position === 'center' ? 'translate(-50%, -50%)' : 'translateX(-50%)';
    tooltip.style.right = 'auto';
    return;
  }

  const rect = target.getBoundingClientRect();
  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  const scrollLeft = window.scrollX || document.documentElement.scrollLeft;
  const tooltipRect = tooltip.getBoundingClientRect();
  const gap = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let top = rect.top + scrollTop;
  let left = rect.left + scrollLeft;

  switch (step.position) {
    case 'right':
      left = rect.right + scrollLeft + gap;
      top = rect.top + scrollTop + rect.height / 2 - tooltipRect.height / 2;
      break;
    case 'left':
      left = rect.left + scrollLeft - tooltipRect.width - gap;
      top = rect.top + scrollTop + rect.height / 2 - tooltipRect.height / 2;
      break;
    case 'bottom':
      top = rect.bottom + scrollTop + gap;
      left = rect.left + scrollLeft + rect.width / 2 - tooltipRect.width / 2;
      break;
    case 'top':
      top = rect.top + scrollTop - tooltipRect.height - gap;
      left = rect.left + scrollLeft + rect.width / 2 - tooltipRect.width / 2;
      break;
  }

  // Keep inside viewport
  if (left < 12) left = 12;
  if (left + tooltipRect.width > vw - 12) left = vw - tooltipRect.width - 12;
  if (top < 12) top = 12;
  if (top + tooltipRect.height > vh + scrollTop - 12) top = vh + scrollTop - tooltipRect.height - 12;

  tooltip.style.position = 'absolute';
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  tooltip.style.right = 'auto';
  tooltip.style.bottom = 'auto';
  tooltip.style.transform = 'none';
}

function scrollIntoViewIfNeeded(target: Element): void {
  if (typeof window === 'undefined') return;
  const rect = target.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > window.innerHeight || rect.left < 0 || rect.right > window.innerWidth) {
    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  }
}

function renderStep(): void {
  if (!state) return;
  const step = state.steps[state.index];
  const target = getElement(step.target) || document.body;
  if (state.tooltipWrap) {
    state.tooltipWrap.innerHTML = renderTourStepHtml(step, state.index, state.steps.length, state.locale, isMobile());
  }
  positionHighlight(target);
  positionTooltip(target, step);
  scrollIntoViewIfNeeded(target);
  bindTooltipEvents();
}

function completeTour(): void {
  if (!state) return;
  const overlay = state.overlay;
  if (overlay) overlay.setAttribute('hidden', '');
  state.onComplete?.();
  state = null;
}

function bindTooltipEvents(): void {
  if (!state) return;
  const overlay = state.overlay;
  if (!overlay) return;
  const closeBtn = overlay.querySelector('.tour-close') as HTMLElement | null;
  const skipBtn = overlay.querySelector('.tour-skip') as HTMLElement | null;
  const prevBtn = overlay.querySelector('.tour-prev') as HTMLElement | null;
  const nextBtn = overlay.querySelector('.tour-next') as HTMLElement | null;

  closeBtn?.addEventListener('click', completeTour);
  skipBtn?.addEventListener('click', completeTour);
  prevBtn?.addEventListener('click', () => {
    if (state && state.index > 0) {
      state.index -= 1;
      renderStep();
    }
  });
  nextBtn?.addEventListener('click', () => {
    if (!state) return;
    if (state.index >= state.steps.length - 1) {
      completeTour();
    } else {
      state.index += 1;
      renderStep();
    }
  });

  /* Botón de acción del paso: el handler inline quedó bloqueado por el CSP,
     así que el código a ejecutar viaja en data-tour-action con la forma
     "window.nombreFuncion()" y se resuelve contra window. */
  const actionBtn = overlay.querySelector('.tour-action[data-tour-action]') as HTMLElement | null;
  const actionCode = actionBtn?.getAttribute('data-tour-action') || '';
  const actionMatch = /^window\.([A-Za-z0-9_]+)\(\)$/.exec(actionCode);
  if (actionBtn && actionMatch) {
    const fnName = actionMatch[1];
    actionBtn.addEventListener('click', () => {
      const fn = (window as unknown as Record<string, unknown>)[fnName];
      if (typeof fn === 'function') (fn as () => void)();
      else console.error('[tour] No se encontró la función "' + fnName + '".');
    });
  } else if (actionBtn && actionCode) {
    console.error('[tour] data-tour-action inválido (se esperaba "window.fn()"): ' + actionCode);
  }

  // Click backdrop to close, but not on tooltip
  overlay.addEventListener('click', (e: Event) => {
    if (e.target === overlay || e.target === overlay.querySelector('.tour-backdrop')) {
      completeTour();
    }
  });
}

function onResize(): void {
  if (!state) return;
  const step = state.steps[state.index];
  const target = getElement(step.target) || document.body;
  positionHighlight(target);
  positionTooltip(target, step);
}

function onKeyDown(e: KeyboardEvent): void {
  if (!state) return;
  if (e.key === 'Escape') completeTour();
  if (e.key === 'ArrowRight') {
    if (state.index >= state.steps.length - 1) completeTour();
    else { state.index += 1; renderStep(); }
  }
  if (e.key === 'ArrowLeft' && state.index > 0) {
    state.index -= 1;
    renderStep();
  }
}

/**
 * Start the interactive tour in the browser. Guarded so the module can be
 * imported safely in non-browser contexts (e.g. Bun tests).
 */
export function startTour(steps: TourStep[], onComplete?: () => void, locale: TourLocale = 'es'): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (!steps.length) return;

  // Ensure overlay exists
  let overlay = document.getElementById('tour-overlay') as HTMLElement | null;
  if (!overlay) {
    const wrap = document.createElement('div');
    wrap.innerHTML = buildTourOverlayHtml();
    document.body.appendChild(wrap);
    overlay = document.getElementById('tour-overlay') as HTMLElement | null;
  }
  if (!overlay) return;

  state = {
    steps,
    index: 0,
    locale,
    onComplete,
    overlay,
    highlight: (document.getElementById('tour-highlight') as HTMLElement | null) || undefined,
    tooltipWrap: (document.getElementById('tour-tooltip-wrap') as HTMLElement | null) || undefined,
  };

  overlay.removeAttribute('hidden');
  renderStep();

  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('scroll', onResize, { passive: true });
  document.addEventListener('keydown', onKeyDown);
}

/**
 * Public helpers exposed on window so inline handlers (e.g. action buttons)
 * and external restart links can control the tour.
 */
declare global {
  interface Window {
    tourNext?: () => void;
    tourPrev?: () => void;
    tourComplete?: () => void;
    startProductTour?: (locale?: TourLocale) => void;
    startProductTourWithSteps?: (steps: TourStep[], locale?: TourLocale) => void;
  }
}

function markTourCompletedCallback(): void {
  // userId=0 lets the server default to the currently authenticated user.
  markTourCompleted(0).catch(() => {});
}

if (typeof window !== 'undefined') {
  window.tourNext = () => {
    if (!state) return;
    if (state.index >= state.steps.length - 1) completeTour();
    else { state.index += 1; renderStep(); }
  };
  window.tourPrev = () => {
    if (state && state.index > 0) { state.index -= 1; renderStep(); }
  };
  window.tourComplete = completeTour;
  window.startProductTour = (locale?: TourLocale) => startTour(getDefaultTourSteps(locale), markTourCompletedCallback, locale);
  window.startProductTourWithSteps = (steps: TourStep[], locale?: TourLocale) => startTour(steps, markTourCompletedCallback, locale);
}

/**
 * Check whether the tour has been completed for the current user.
 */
export async function isTourCompleted(userId: number): Promise<boolean> {
  try {
    const res = await fetch(`/admin/api/tour/completed?userId=${encodeURIComponent(userId)}`);
    if (!res.ok) return false;
    const data = await res.json();
    return data.completed === true;
  } catch {
    return false;
  }
}

/**
 * Mark the tour as completed for the current user.
 */
export async function markTourCompleted(userId: number): Promise<boolean> {
  try {
    // El POST pasa por csrfMiddleware: sin el header x-csrf-token el servidor
    // responde 403 y el estado "completed" nunca persiste, con lo que el tour
    // reaparece en cada navegación. El token vive en la cookie csrf_token,
    // igual que en el resto de los fetches del panel.
    const csrfToken = (document.cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
    const res = await fetch('/admin/api/tour/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
      body: JSON.stringify({ userId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
