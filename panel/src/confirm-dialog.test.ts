/**
 * confirm-dialog.test.ts - Unit tests for the design-system confirmation dialog (CW-53)
 *
 * Covers the static markup (render), the Promise contract (accept / cancel /
 * ESC / backdrop), the basic focus trap, and the global data-confirm
 * interception for forms (submit), submit buttons (click) and anchors (click). Also guards the CW-53
 * migration: no native confirm() call may remain in panel/src (except the
 * dialog module itself), and no inline onsubmit="return confirm(...)" pattern.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { Window } from 'happy-dom';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { confirmDialogHtml, installConfirmDialog, CONFIRM_DIALOG_ID } from './confirm-dialog';

/**
 * setup - Fresh happy-dom window with the dialog installed.
 */
function setup() {
  const win = new Window() as any;
  installConfirmDialog(win);
  const doc = win.document;
  const backdrop = doc.getElementById(CONFIRM_DIALOG_ID);
  const confirmBtn = backdrop.querySelector('#cds-confirm');
  const cancelBtn = backdrop.querySelector('#cds-cancel');
  return { win, doc, backdrop, confirmBtn, cancelBtn, confirmDialog: win.confirmDialog };
}

/** flush - Let the promise microtasks (and the queue pump timer) run. */
async function flush(win: any, ms = 5) {
  await new Promise((r) => setTimeout(r, ms));
}

describe('confirmDialogHtml', () => {
  it('renders an accessible dialog skeleton with design-system classes', () => {
    const html = confirmDialogHtml();
    expect(html).toContain('id="cds-backdrop"');
    expect(html).toContain('class="cds-backdrop"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="cds-title"');
    expect(html).toContain('aria-describedby="cds-message"');
    expect(html).toContain('hidden');
    expect(html).toContain('id="cds-confirm"');
    expect(html).toContain('id="cds-cancel"');
  });
});

describe('installConfirmDialog', () => {
  it('injects the dialog into the document once (idempotent)', () => {
    const win = new Window() as any;
    installConfirmDialog(win);
    installConfirmDialog(win);
    expect(win.document.querySelectorAll(`#${CONFIRM_DIALOG_ID}`).length).toBe(1);
  });

  it('exposes window.confirmDialog returning a Promise', () => {
    const { confirmDialog } = setup();
    expect(typeof confirmDialog).toBe('function');
    const p = confirmDialog({ message: '¿Eliminar?' });
    expect(p).toBeInstanceOf(Promise);
    // Leave no dangling dialog for later assertions.
    p.then(() => {});
  });
});

describe('confirmDialog behavior', () => {
  let ctx: ReturnType<typeof setup>;

  beforeEach(() => {
    ctx = setup();
  });

  it('renders title, message and labels when opened', async () => {
    const p = ctx.confirmDialog({ title: 'Desconectar cuenta', message: '¿Desconectás todo?', confirmLabel: 'Sí, desconectar', cancelLabel: 'Volver' });
    await flush(ctx.win);
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(false);
    expect(ctx.backdrop.querySelector('#cds-title').textContent).toBe('Desconectar cuenta');
    expect(ctx.backdrop.querySelector('#cds-message').textContent).toBe('¿Desconectás todo?');
    expect(ctx.confirmBtn.textContent).toBe('Sí, desconectar');
    expect(ctx.cancelBtn.textContent).toBe('Volver');
    ctx.cancelBtn.click();
    await expect(p).resolves.toBe(false);
  });

  it('uses defaults and the danger style for destructive actions', async () => {
    const p = ctx.confirmDialog({ message: '¿Eliminar?' });
    await flush(ctx.win);
    expect(ctx.backdrop.querySelector('#cds-title').textContent).toBe('Confirmar acción');
    expect(ctx.confirmBtn.className).toBe('danger');
    expect(ctx.confirmBtn.textContent).toBe('Confirmar');
    ctx.cancelBtn.click();
    await p;
  });

  it('uses the primary style when danger is false', async () => {
    const p = ctx.confirmDialog({ message: '¿Cerrar sesión?', danger: false });
    await flush(ctx.win);
    expect(ctx.confirmBtn.className).toBe('');
    expect(ctx.confirmBtn.textContent).toBe('Sí, continuar');
    ctx.cancelBtn.click();
    await p;
  });

  it('resolves true when the confirm button is clicked', async () => {
    const p = ctx.confirmDialog({ message: '¿Seguir?' });
    await flush(ctx.win);
    ctx.confirmBtn.click();
    await expect(p).resolves.toBe(true);
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(true);
  });

  it('resolves false when the cancel button is clicked', async () => {
    const p = ctx.confirmDialog({ message: '¿Seguir?' });
    await flush(ctx.win);
    ctx.cancelBtn.click();
    await expect(p).resolves.toBe(false);
  });

  it('resolves false on Escape', async () => {
    const p = ctx.confirmDialog({ message: '¿Seguir?' });
    await flush(ctx.win);
    ctx.doc.dispatchEvent(new ctx.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await expect(p).resolves.toBe(false);
  });

  it('resolves false on backdrop click', async () => {
    const p = ctx.confirmDialog({ message: '¿Seguir?' });
    await flush(ctx.win);
    ctx.backdrop.dispatchEvent(new ctx.win.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await expect(p).resolves.toBe(false);
  });

  it('keeps the dialog open when clicking inside it', async () => {
    const p = ctx.confirmDialog({ message: '¿Seguir?' });
    await flush(ctx.win);
    const dialog = ctx.backdrop.querySelector('.cds-dialog');
    dialog.dispatchEvent(new ctx.win.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    let settled = false;
    p.then(() => { settled = true; });
    await flush(ctx.win);
    expect(settled).toBe(false);
    ctx.cancelBtn.click();
    await p;
  });

  it('keeps focus inside the dialog (Tab wraps between actions)', async () => {
    const p = ctx.confirmDialog({ message: '¿Seguir?' });
    await flush(ctx.win);
    expect(ctx.doc.activeElement).toBe(ctx.cancelBtn);
    ctx.confirmBtn.focus();
    ctx.doc.dispatchEvent(new ctx.win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    await flush(ctx.win);
    expect(ctx.doc.activeElement).toBe(ctx.cancelBtn);
    ctx.cancelBtn.click();
    await p;
  });

  it('restores focus to the element that opened the dialog', async () => {
    const trigger = ctx.doc.createElement('button');
    ctx.doc.body.appendChild(trigger);
    trigger.focus();
    const p = ctx.confirmDialog({ message: '¿Seguir?' });
    await flush(ctx.win);
    ctx.confirmBtn.click();
    await p;
    expect(ctx.doc.activeElement).toBe(trigger);
  });

  it('queues concurrent calls and shows one dialog at a time', async () => {
    const results: boolean[] = [];
    const p1 = ctx.confirmDialog({ message: 'Primera' }).then((ok: boolean) => { results.push(ok); });
    const p2 = ctx.confirmDialog({ message: 'Segunda' }).then((ok: boolean) => { results.push(ok); });
    await flush(ctx.win);
    expect(ctx.backdrop.querySelector('#cds-message').textContent).toBe('Primera');
    ctx.confirmBtn.click();
    await flush(ctx.win);
    expect(ctx.backdrop.querySelector('#cds-message').textContent).toBe('Segunda');
    ctx.cancelBtn.click();
    await Promise.all([p1, p2]);
    expect(results).toEqual([true, false]);
  });
});

describe('data-confirm interception', () => {
  let ctx: ReturnType<typeof setup>;

  beforeEach(() => {
    ctx = setup();
  });

  it('pauses form submission until confirmed, then re-submits', async () => {
    const form = ctx.doc.createElement('form');
    form.setAttribute('data-confirm', '¿Eliminar esta cuenta?');
    form.setAttribute('action', '/admin/x/delete');
    form.setAttribute('method', 'POST');
    ctx.doc.body.appendChild(form);

    let submitCalls = 0;
    form.addEventListener('submit', (e: any) => { submitCalls += 1; e.preventDefault(); });
    const requestSubmit = (): void => { submitCalls += 1; };
    form.requestSubmit = requestSubmit;

    form.dispatchEvent(new ctx.win.Event('submit', { bubbles: true, cancelable: true }));
    await flush(ctx.win);
    expect(submitCalls).toBe(0); // paused by the dialog
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(false);

    ctx.confirmBtn.click();
    await flush(ctx.win);
    expect(submitCalls).toBe(1); // re-submitted after confirmation
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(true);
  });

  it('cancelling the dialog never re-submits the form', async () => {
    const form = ctx.doc.createElement('form');
    form.setAttribute('data-confirm', '¿Eliminar?');
    ctx.doc.body.appendChild(form);
    let submitCalls = 0;
    form.addEventListener('submit', (e: any) => { submitCalls += 1; e.preventDefault(); });

    form.dispatchEvent(new ctx.win.Event('submit', { bubbles: true, cancelable: true }));
    await flush(ctx.win);
    ctx.cancelBtn.click();
    await flush(ctx.win);
    expect(submitCalls).toBe(0);
  });

  it('respects data-confirm-danger="false" for non-destructive forms', async () => {
    const form = ctx.doc.createElement('form');
    form.setAttribute('data-confirm', '¿Cerrar sesión?');
    form.setAttribute('data-confirm-danger', 'false');
    ctx.doc.body.appendChild(form);

    form.dispatchEvent(new ctx.win.Event('submit', { bubbles: true, cancelable: true }));
    await flush(ctx.win);
    expect(ctx.confirmBtn.className).toBe('');
    ctx.cancelBtn.click();
    await flush(ctx.win);
  });

  it('pauses anchor navigation until confirmed', async () => {
    const anchor = ctx.doc.createElement('a');
    anchor.setAttribute('href', '/admin/video-projects/7/render');
    anchor.setAttribute('data-confirm', '¿Renderizar el video final?');
    anchor.setAttribute('data-confirm-danger', 'false');
    ctx.doc.body.appendChild(anchor);

    anchor.dispatchEvent(new ctx.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await flush(ctx.win);
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(false);
    expect(ctx.confirmBtn.className).toBe('');

    let navigatedTo: string | null = null;
    ctx.win.location.assign = (url: string) => { navigatedTo = url; };
    ctx.confirmBtn.click();
    await flush(ctx.win);
    expect(navigatedTo !== null ? navigatedTo : '').toBe('/admin/video-projects/7/render');
  });

  it('does not intercept anchors without data-confirm', async () => {
    const anchor = ctx.doc.createElement('a');
    anchor.setAttribute('href', '/admin/nowhere');
    ctx.doc.body.appendChild(anchor);
    let prevented = true;
    anchor.addEventListener('click', (e: any) => { e.preventDefault(); prevented = false; });
    anchor.dispatchEvent(new ctx.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await flush(ctx.win);
    expect(prevented).toBe(false);
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(true);
  });

  it('pauses a data-confirm submit button until confirmed, then re-clicks it', async () => {
    const form = ctx.doc.createElement('form');
    form.setAttribute('action', '/admin/byok/clear');
    form.setAttribute('method', 'POST');
    const button = ctx.doc.createElement('button');
    button.setAttribute('type', 'submit');
    button.setAttribute('name', '_action');
    button.setAttribute('value', 'clear');
    button.setAttribute('formaction', '/admin/byok/clear');
    button.setAttribute('data-confirm', '¿Eliminar tu proveedor BYOK?');
    form.appendChild(button);
    ctx.doc.body.appendChild(form);

    let submitCalls = 0;
    form.addEventListener('submit', (e: any) => { submitCalls += 1; e.preventDefault(); });

    button.dispatchEvent(new ctx.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await flush(ctx.win);
    expect(submitCalls).toBe(0); // paused by the dialog
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(false);

    ctx.confirmBtn.click();
    await flush(ctx.win);
    expect(submitCalls).toBe(1); // re-clicked after confirmation, native submit ran
    expect(ctx.backdrop.hasAttribute('hidden')).toBe(true);
  });

  it('cancelling the dialog never re-clicks a data-confirm submit button', async () => {
    const form = ctx.doc.createElement('form');
    const button = ctx.doc.createElement('button');
    button.setAttribute('type', 'submit');
    button.setAttribute('data-confirm', '¿Eliminar?');
    form.appendChild(button);
    ctx.doc.body.appendChild(form);

    let submitCalls = 0;
    form.addEventListener('submit', (e: any) => { submitCalls += 1; e.preventDefault(); });

    button.dispatchEvent(new ctx.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await flush(ctx.win);
    ctx.cancelBtn.click();
    await flush(ctx.win);
    expect(submitCalls).toBe(0);
  });
});

describe('CW-53 migration guard', () => {
  it('no native confirm() call remains in panel/src', () => {
    const srcDir = join(import.meta.dir);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) { walk(full); continue; }
        if (!full.endsWith('.ts') || full.endsWith('.test.ts')) continue;
        const text = readFileSync(full, 'utf8');
        // Match real call sites: confirm(' / confirm(" / window.confirm(
        const lines = text.split('\n');
        lines.forEach((line, i) => {
          if (/[^.a-zA-Z]confirm\(['"]/.test(line) || /window\.confirm\(/.test(line)) {
            offenders.push(`${full}:${i + 1}: ${line.trim()}`);
          }
        });
      }
    };
    walk(srcDir);
    expect(offenders).toEqual([]);
  });

  it('no inline onsubmit="return confirm(...)" attribute remains in panel/src', () => {
    const srcDir = join(import.meta.dir);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) { walk(full); continue; }
        if (!full.endsWith('.ts') || full.endsWith('.test.ts')) continue;
        if (full.endsWith('confirm-dialog.ts')) continue; // the dialog module documents the old pattern in a comment
        const text = readFileSync(full, 'utf8');
        if (/onsubmit="return confirm\(/.test(text)) offenders.push(full);
      }
    };
    walk(srcDir);
    expect(offenders).toEqual([]);
  });
});
