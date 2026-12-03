/**
 * confirm-dialog.ts - Design-system confirmation dialog (CW-53)
 *
 * Replaces the native `confirm()` browser dialog with an accessible modal
 * styled by the design tokens (`public/css/design-tokens.css`, classes `cds-*`).
 *
 * Two consumption paths:
 *  - Browser: bundled to `public/confirm-dialog.js` (see package.json `build`)
 *    and loaded with a CSP nonce from the admin layout. It self-installs,
 *    exposes `window.confirmDialog(options) -> Promise<boolean>` and globally
 *    intercepts `data-confirm` attributes on forms (submit), submit buttons
 *    inside forms (click) and anchors (click).
 *  - Tests: import `confirmDialogHtml` / `installConfirmDialog` directly and
 *    drive them with any DOM implementation (e.g. happy-dom).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/** Options accepted by confirmDialog(). */
export interface ConfirmDialogOptions {
  /** Dialog heading. Defaults to 'Confirmar acción'. */
  title?: string;
  /** Body text. Rendered with textContent (XSS-safe); newlines are preserved. */
  message: string;
  /** Label of the confirm button. Defaults to 'Confirmar' ('Sí, continuar' when not danger). */
  confirmLabel?: string;
  /** Label of the cancel button. Defaults to 'Cancelar'. */
  cancelLabel?: string;
  /** When true the confirm button uses the danger style. Defaults to true. */
  danger?: boolean;
}

export const CONFIRM_DIALOG_DEFAULTS = {
  title: 'Confirmar acción',
  confirmLabel: 'Confirmar',
  cancelLabel: 'Cancelar',
};

/** Id of the single shared dialog instance injected into the DOM. */
export const CONFIRM_DIALOG_ID = 'cds-backdrop';

/**
 * confirmDialogHtml - Static markup of the shared dialog.
 *
 * Injected once by `installConfirmDialog` if not already present, so pages do
 * not need to include it in their templates.
 */
export function confirmDialogHtml(): string {
  return `<div id="${CONFIRM_DIALOG_ID}" class="cds-backdrop" hidden>
  <div class="cds-dialog" role="dialog" aria-modal="true" aria-labelledby="cds-title" aria-describedby="cds-message">
    <h3 id="cds-title" class="cds-title"></h3>
    <p id="cds-message" class="cds-message"></p>
    <div class="cds-actions">
      <button type="button" id="cds-cancel" class="secondary"></button>
      <button type="button" id="cds-confirm" class="danger"></button>
    </div>
  </div>
</div>`;
}

/** Minimal window/document shape the installer needs (kept loose for happy-dom). */
type AnyWindow = any;

/**
 * installConfirmDialog - Mount the shared dialog into `win.document` and wire
 * `win.confirmDialog` plus the global `data-confirm` interception.
 *
 * Interception contract (replaces the old inline `onsubmit="return confirm(...)"`):
 *  - `<form data-confirm="...">` -> the submit event is paused until the user
 *    confirms; on confirm the form is re-submitted (native validation keeps
 *    working via requestSubmit).
 *  - `<a href="..." data-confirm="...">` (or any element inside such an anchor)
 *    -> navigation is paused until the user confirms.
 *  - `<button type="submit" data-confirm="...">` (inside any form) -> the submit
 *    is paused until the user confirms; on confirm the button is re-clicked so
 *    its `formaction` / `formmethod` and the clicked button's name/value pair
 *    are preserved by the native submit.
 *  - `data-confirm-danger="false"` opts out of the danger button style for
 *    non-destructive actions (logout, approve, render, apply update, reactivate).
 *
 * Idempotent: safe to call multiple times; subsequent calls are no-ops.
 */
export function installConfirmDialog(win: AnyWindow): void {
  if (!win || !win.document) return;
  if (win.__cdsInstalled) return;
  win.__cdsInstalled = true;
  const doc = win.document;

  // --- Shared dialog element -------------------------------------------------
  let backdrop = doc.getElementById(CONFIRM_DIALOG_ID);
  if (!backdrop) {
    const tpl = doc.createElement('template');
    tpl.innerHTML = confirmDialogHtml().trim();
    backdrop = tpl.content.firstElementChild;
    doc.body.appendChild(backdrop);
  }
  const dialogEl = backdrop.querySelector('.cds-dialog');
  const titleEl = backdrop.querySelector('#cds-title');
  const messageEl = backdrop.querySelector('#cds-message');
  const confirmBtn = backdrop.querySelector('#cds-confirm');
  const cancelBtn = backdrop.querySelector('#cds-cancel');

  const queue: Array<{ options: ConfirmDialogOptions; resolve: (ok: boolean) => void }> = [];
  let current: { options: ConfirmDialogOptions; resolve: (ok: boolean) => void } | null = null;
  let lastTrigger: any = null;

  function render(opts: ConfirmDialogOptions) {
    const danger = opts.danger !== false;
    titleEl.textContent = opts.title || CONFIRM_DIALOG_DEFAULTS.title;
    messageEl.textContent = opts.message || '';
    confirmBtn.textContent = opts.confirmLabel || (danger ? CONFIRM_DIALOG_DEFAULTS.confirmLabel : 'Sí, continuar');
    cancelBtn.textContent = opts.cancelLabel || CONFIRM_DIALOG_DEFAULTS.cancelLabel;
    confirmBtn.className = danger ? 'danger' : '';
    confirmBtn.setAttribute('aria-label', confirmBtn.textContent);
  }

  function settle(ok: boolean) {
    const item = current;
    current = null;
    backdrop.setAttribute('hidden', '');
    if (item) item.resolve(ok);
    if (lastTrigger && lastTrigger.focus) {
      try { lastTrigger.focus(); } catch { /* detached element */ }
    }
    lastTrigger = null;
    // Drain the queue on the next tick so chained dialogs do not nest.
    if (queue.length) setTimeout(pump, 0);
  }

  function pump() {
    if (current || !queue.length) return;
    const next = queue.shift();
    if (!next) return;
    current = next;
    lastTrigger = doc.activeElement;
    render(next.options);
    backdrop.removeAttribute('hidden');
    // Focus the safe action (cancel) first, like the F2.3 connections dialog.
    if (cancelBtn.focus) cancelBtn.focus();
  }

  /**
   * confirmDialog - Open the modal and resolve true (confirm) or false
   * (cancel / ESC / backdrop click). Concurrent calls are queued.
   */
  function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
    return new Promise((resolve) => {
      queue.push({ options: options || { message: '' }, resolve });
      pump();
    });
  }

  // --- Focus trap + Escape ---------------------------------------------------
  doc.addEventListener('keydown', (e: any) => {
    if (!current || backdrop.hasAttribute('hidden')) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault();
      settle(false);
      return;
    }
    if (e.key === 'Tab') {
      const focusables = [cancelBtn, confirmBtn].filter((el) => el && !el.disabled);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = doc.activeElement;
      if (e.shiftKey) {
        if (active === first || !backdrop.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !backdrop.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  backdrop.addEventListener('mousedown', (e: any) => {
    if (e.target === backdrop) settle(false);
  });
  cancelBtn.addEventListener('click', () => settle(false));
  confirmBtn.addEventListener('click', () => settle(true));

  // --- Global data-confirm interception --------------------------------------
  const passForms = new WeakSet();
  const passButtons = new WeakSet();

  doc.addEventListener('submit', (e: any) => {
    const form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    const message = form.getAttribute && form.getAttribute('data-confirm');
    if (!message) return;
    if (passForms.has(form)) return; // re-submission after confirmation
    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    const danger = form.getAttribute('data-confirm-danger') !== 'false';
    confirmDialog({ message, danger }).then((ok) => {
      if (!ok) return;
      passForms.add(form);
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else if (form.submit) form.submit();
    });
  }, true);

  doc.addEventListener('click', (e: any) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-confirm]') : null;
    if (!el || el.tagName === 'FORM') return; // forms are handled on submit
    // Submit buttons inside a form: pause the submit (capture phase runs before
    // it) and re-click on confirm so formaction and the button's name/value
    // survive the native submission. `passButtons` lets the re-click through.
    if (el.tagName === 'BUTTON' && el.type === 'submit') {
      const form = el.form || (el.closest ? el.closest('form') : null);
      if (!form) return;
      if (passButtons.has(el)) return; // re-click after confirmation
      e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      const danger = el.getAttribute('data-confirm-danger') !== 'false';
      confirmDialog({ message: el.getAttribute('data-confirm'), danger }).then((ok) => {
        if (!ok) return;
        passButtons.add(el);
        el.click();
      });
      return;
    }
    const anchor = el.tagName === 'A' ? el : (el.closest ? el.closest('a') : null);
    if (!anchor || !anchor.getAttribute('href')) return;
    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    const danger = el.getAttribute('data-confirm-danger') !== 'false';
    const href = anchor.getAttribute('href');
    confirmDialog({ message: el.getAttribute('data-confirm'), danger }).then((ok) => {
      if (!ok) return;
      if (typeof win.location.assign === 'function') win.location.assign(href);
      else win.location.href = href;
    });
  }, true);

  win.confirmDialog = confirmDialog;
}

// Self-install in the browser bundle (no-op under Bun/tests without DOM).
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  installConfirmDialog(window);
}
