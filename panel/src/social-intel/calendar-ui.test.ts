/**
 * calendar-ui.test.ts - Unit tests for the social calendar UI page
 *
 * Verifies that the social-calendar page renders scheduled posts as draggable
 * cards, emits accessible markup, and executes its inline drag-and-drop and
 * keyboard navigation scripts correctly against a lightweight fake DOM.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

/**
 * Ensures required secrets are present before importing view code that reads them.
 *
 * The calendar page module is imported after this block; it expects encryption
 * and session secrets to be defined at import time. Production values are left
 * untouched, and short test values are injected only when missing.
 */
beforeAll(() => {
  // Enforce a sufficiently long encryption key so view helpers do not reject it.
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { socialCalendarPage } from '../views';

/**
 * mockUser - Default admin user passed to the page renderer.
 *
 * Used as the authenticated context for every calendar page invocation.
 */
const mockUser = { username: 'cal-ui', role: 'admin' };

/**
 * mockItem - Builds a baseline calendar item fixture with optional overrides.
 * @param overrides - Partial object merged into the default item shape.
 * @returns A synthetic calendar item ready for `socialCalendarPage`.
 */
function mockItem(overrides: Partial<any> = {}): any {
  return {
    id: 1,
    draft_id: 10,
    channel: 'linkedin_personal',
    account_id: null,
    title: 'Post de prueba',
    date: '2026-08-10T09:00:00Z',
    type: 'scheduled',
    status: 'pending',
    url: null,
    campaign_id: null,
    campaign_name: null,
    campaign_color: null,
    is_thread_post: 0,
    thread_parent_id: null,
    thread_order: 0,
    // Merge caller-provided overrides on top of the default fields above.
    ...overrides,
  };
}

/**
 * buildFakeElement - Creates a lightweight DOM element surrogate for testing.
 * @param tag - Tag name to assign to the fake element.
 * @param dataset - Initial `dataset` key/value pairs.
 * @param options - Additional properties merged into the element.
 * @returns A mock element supporting classList, querySelector, and drag helpers.
 */
function buildFakeElement(tag: string, dataset: Record<string, string> = {}, options: Partial<any> = {}): any {
  const children: any[] = [];
  const classes = new Set<string>();
  const datasetProxy = { ...dataset };
  const el: any = {
    tagName: tag,
    dataset: datasetProxy,
    children,
    style: {},
    textContent: '',
    parentNode: null,
    classList: {
      add: (cls: string) => classes.add(cls),
      remove: (cls: string) => classes.delete(cls),
      toggle: (cls: string, force?: boolean) => {
        if (force === true) { classes.add(cls); return true; }
        if (force === false) { classes.delete(cls); return false; }
        if (classes.has(cls)) { classes.delete(cls); return false; }
        classes.add(cls); return true;
      },
      contains: (cls: string) => classes.has(cls),
    },
    setAttribute: (name: string, value: string) => { el[name] = value; },
    getAttribute: (name: string) => el[name],
    querySelector: (sel: string) => children.find((c: any) => c.matches && c.matches(sel)) || null,
    querySelectorAll: (sel: string) => children.filter((c: any) => c.matches && c.matches(sel)),
    appendChild: (child: any) => { children.push(child); child.parentNode = el; return child; },
    removeChild: (child: any) => {
      const idx = children.indexOf(child);
      if (idx >= 0) { children.splice(idx, 1); child.parentNode = null; }
      return child;
    },
    addEventListener: () => {},
    focus: () => {},
    closest: (sel: string) => {
      let node: any = el;
      while (node) {
        if (node.matches && node.matches(sel)) return node;
        node = node.parentNode;
      }
      return null;
    },
    matches: (sel: string) => {
      // Supports class selectors plus attribute selectors such as [data-day="..."].
      const parts = sel.split(/\[|\]|=/).filter(Boolean);
      if (parts[0] && parts[0].startsWith('.')) {
        const cls = parts[0].slice(1);
        if (!classes.has(cls)) return false;
      }
      for (let i = 1; i < parts.length; i += 2) {
        const attr = parts[i].trim();
        const val = parts[i + 1]?.replace(/"/g, '').trim();
        if (attr === 'data-day' && datasetProxy.day !== val) return false;
        if (attr === 'data-type' && datasetProxy.type !== val) return false;
      }
      return true;
    },
    ...options,
  };
  return el;
}

/**
 * buildFakeDom - Assembles a fake document tree matching the calendar markup.
 * @returns An object exposing the fake document, day cells, grid, announcer, and body.
 */
function buildFakeDom(): any {
  const cells: any[] = [];
  // Generate one calendar cell for each day of August 2026.
  for (let day = 1; day <= 31; day++) {
    const dateStr = `2026-08-${String(day).padStart(2, '0')}`;
    const cellItems = buildFakeElement('div', { day: dateStr, count: '0', max: '5' }, { className: 'cal-cell-items' });
    const cell = buildFakeElement('div', { day: dateStr, count: '0', max: '5' });
    cell.classList.add('cal-cell');
    cell.appendChild(cellItems);
    cells.push(cell);
  }

  const grid = buildFakeElement('div', { maxPosts: '5' });
  grid.classList.add('cal-grid');
  for (const c of cells) grid.appendChild(c);

  const announcer = buildFakeElement('div');
  announcer.id = 'cal-announcer';

  const body = buildFakeElement('body');
  body.appendChild(grid);
  body.appendChild(announcer);

  // Hard-code the selectors the calendar script is expected to query.
  const doc: any = {
    body,
    createElement: (tag: string) => buildFakeElement(tag),
    // The calendar bundle registers delegated listeners at load time
    // (click for view switching); tests that assert on listeners override this.
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: (id: string) => {
      if (id === 'cal-announcer') return announcer;
      return null;
    },
    querySelector: (sel: string) => {
      if (sel === '.cal-grid[data-max-posts]') return grid;
      if (sel === 'tbody tr[data-id="1"]') return null;
      return null;
    },
    querySelectorAll: (sel: string) => {
      if (sel === '.cal-cell[data-day]') return cells;
      if (sel === '.cal-item[data-type="scheduled"]') return [];
      if (sel === '.cal-cell-drag-over') return [];
      return [];
    },
  };

  return { doc, cells, grid, announcer, body };
}

/**
 * extractScript - Pulls the inline calendar script out of rendered HTML.
 * @param html - Full HTML returned by `socialCalendarPage`.
 * @returns The contents of the inline `<script>` block.
 * @throws If no inline script containing `window.calDragStart` is found.
 */
function extractScript(html: string): string {
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  // Identify the calendar bundle by the presence of its drag-start global.
  const calendarMatch = matches.find(m => m[1].includes('window.calDragStart'));
  if (!calendarMatch) throw new Error('Calendar inline script not found in page');
  return calendarMatch[1];
}

/**
 * Calendar UI - End-to-end behavior of the social calendar page.
 *
 * Covers rendering of accessible draggable cards, drop-to-move API calls,
 * capacity guarding, and keyboard navigation handler exposure.
 */
describe('Calendar UI', () => {
  it('renders scheduled posts as draggable cards inside day cells', () => {
    const items = [mockItem(), mockItem({ id: 2, title: 'Segundo post', date: '2026-08-11T14:30:00Z', channel: 'twitter' })];
    const html = socialCalendarPage(mockUser, items, '2026-08-01', '2026-08-31');

    expect(html).toContain('draggable="true"');
    expect(html).toContain('role="button"');
    expect(html).toContain('aria-grabbed="false"');
    expect(html).toContain('data-id="1"');
    expect(html).toContain('data-id="2"');
    // Drag/keyboard handlers are wired via grid delegation (CSP blocks inline handlers).
    expect(html).not.toContain('ondragstart=');
    expect(html).not.toContain('ondrop=');
    expect(html).toContain("addEventListener('dragstart'");
    expect(html).toContain("addEventListener('keydown'");
    expect(html).toContain('data-day="2026-08-10"');
    expect(html).toContain('data-day="2026-08-11"');
    expect(html).toContain('cal-cell-today');
    expect(html).toContain('role="grid"');
    expect(html).toContain('aria-live="polite"');
  });

  it('calls the move API when a card is dropped on a day', async () => {
    const items = [mockItem()];
    const html = socialCalendarPage(mockUser, items, '2026-08-01', '2026-08-31');
    const scriptCode = extractScript(html);

    const fetchCalls: { url: string; opts: any }[] = [];
    const mockFetch = async (url: string, opts: any) => {
      fetchCalls.push({ url, opts });
      return { ok: true, json: async () => ({ success: true }) } as any;
    };

    const { doc, cells } = buildFakeDom();
    const win: any = {};
    // Execute the inline calendar script in the fake window/document context.
    const run = new Function('window', 'document', 'fetch', scriptCode);
    run(win, doc, mockFetch);

    // Place the post inside the August 10 cell (cells[9]) with a title child.
    const itemEl = buildFakeElement('div', { id: '1', date: '2026-08-10T09:00:00Z', time: '09:00:00', type: 'scheduled' });
    itemEl.classList.add('cal-item');
    const titleEl = buildFakeElement('div');
    titleEl.textContent = 'Post de prueba';
    titleEl.classList.add('cal-item-title');
    itemEl.appendChild(titleEl);
    cells[9].children[0].appendChild(itemEl);

    const dragEvent: any = {
      // The delegated handler resolves the card from ev.target (not currentTarget).
      target: itemEl,
      dataTransfer: {
        setData: () => {},
        setDragImage: () => {},
        effectAllowed: '',
      },
    };
    win.calDragStart(dragEvent);

    // Simulate dropping the card on the August 11 cell (cells[10]).
    const dropEvent: any = {
      preventDefault: () => {},
      target: {
        closest: () => cells[10],
      },
    };
    await win.calDropOnDay(dropEvent);

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe('/admin/api/social/calendar/1/move');
    expect(fetchCalls[0].opts.method).toBe('POST');
    const body = JSON.parse(fetchCalls[0].opts.body);
    expect(body.scheduled_at).toBe('2026-08-11T09:00:00Z');
  });

  it('does not call the move API when target day is already full', async () => {
    const items = [mockItem()];
    const html = socialCalendarPage(mockUser, items, '2026-08-01', '2026-08-31');
    const scriptCode = extractScript(html);

    const fetchCalls: { url: string; opts: any }[] = [];
    const mockFetch = async (url: string, opts: any) => {
      fetchCalls.push({ url, opts });
      return { ok: true, json: async () => ({ success: true }) } as any;
    };

    const { doc, cells } = buildFakeDom();
    const win: any = {};
    const run = new Function('window', 'document', 'fetch', scriptCode);
    run(win, doc, mockFetch);

    const itemEl = buildFakeElement('div', { id: '1', date: '2026-08-10T09:00:00Z', time: '09:00:00', type: 'scheduled' });
    itemEl.classList.add('cal-item');
    cells[9].children[0].appendChild(itemEl);
    // Mark August 11 (cells[10]) as at the daily post limit so the drop is rejected.
    cells[10].dataset.count = '5';
    cells[10].classList.add('cal-cell-full');

    const dragEvent: any = {
      // The delegated handler resolves the card from ev.target (not currentTarget).
      target: itemEl,
      dataTransfer: {
        setData: () => {},
        setDragImage: () => {},
        effectAllowed: '',
      },
    };
    win.calDragStart(dragEvent);

    const dropEvent: any = {
      preventDefault: () => {},
      target: {
        closest: () => cells[10],
      },
    };
    await win.calDropOnDay(dropEvent);

    expect(fetchCalls.length).toBe(0);
  });

  it('exposes keyboard navigation handlers', () => {
    const html = socialCalendarPage(mockUser, [mockItem()], '2026-08-01', '2026-08-31');
    const scriptCode = extractScript(html);

    const { doc } = buildFakeDom();
    const win: any = {};
    // Run the calendar bundle and confirm it registers the keyboard helpers.
    const run = new Function('window', 'document', 'fetch', scriptCode);
    run(win, doc, () => Promise.resolve({} as any));

    expect(typeof win.calKeyDown).toBe('function');
    expect(typeof win.setCalView).toBe('function');
  });

  it('renders each status as icon + color + text badge (never color alone)', () => {
    const items = [
      mockItem({ id: 1, status: 'pending', type: 'scheduled', draft_status: 'approved' }),
      mockItem({ id: 2, status: 'pending', type: 'scheduled', draft_status: 'pending' }),
      mockItem({ id: 3, status: 'success', type: 'published', draft_status: 'approved', url: 'https://example.com/post' }),
      mockItem({ id: 4, status: 'error', type: 'scheduled', draft_status: 'approved', error_message: 'Rate limit de LinkedIn' }),
    ];
    const html = socialCalendarPage(mockUser, items, '2026-08-01', '2026-08-31');

    // Every state ships its text label plus an aria-hidden icon.
    expect(html).toContain('cal-status-scheduled');
    expect(html).toContain('cal-status-draft');
    expect(html).toContain('cal-status-published');
    expect(html).toContain('cal-status-failed');
    expect(html.match(/cal-status-icon" aria-hidden="true"/g)!.length).toBeGreaterThanOrEqual(4);
    expect(html).toContain('Programado');
    expect(html).toContain('Borrador');
    expect(html).toContain('Publicado');
    expect(html).toContain('Fallido');
    // Failed items expose a human message and the retry action.
    expect(html).toContain('No se pudo publicar');
    expect(html).toContain('data-cal-retry="4"');
    // Failed card carries its state and the popover payload attributes.
    expect(html).toContain('cal-item-failed');
    expect(html).toContain('data-state="failed"');
    expect(html).toContain('data-snippet=');
    expect(html).toContain('data-channel=');
  });

  it('does not render a retry action for non-failed items', () => {
    const html = socialCalendarPage(mockUser, [mockItem({ id: 7, status: 'success', type: 'published', draft_status: 'approved' })], '2026-08-01', '2026-08-31');
    expect(html).not.toContain('data-cal-retry=');
    expect(html).toContain('cal-item-published" tabindex="0"');
    expect(html).toContain('data-state="published"');
  });

  it('renders a friendly empty state linking to the composer when no items exist', () => {
    const html = socialCalendarPage(mockUser, [], '2026-08-01', '2026-08-31');
    expect(html).toContain('Todavía no tenés contenido programado');
    expect(html).toContain('href="/admin/generate"');
    expect(html).toContain('Generar contenido');
    // The empty state replaces the listing table entirely.
    expect(html).not.toContain('<h2>Listado</h2>');
  });

  it('renders human state labels in the listing table (no raw status codes)', () => {
    const items = [
      mockItem({ id: 1, status: 'pending', type: 'scheduled', draft_status: 'approved' }),
      mockItem({ id: 2, status: 'error', type: 'scheduled', draft_status: 'approved' }),
    ];
    const html = socialCalendarPage(mockUser, items, '2026-08-01', '2026-08-31');
    expect(html).not.toContain('>pending<');
    expect(html).not.toContain('>error<');
    expect(html).toContain('<th>Estado</th>');
    expect(html).toContain('Ver borrador');
    expect(html).toContain('data-cal-retry="2"');
  });

  it('retry posts to the publications retry endpoint and treats error=0 as success', async () => {
    const html = socialCalendarPage(mockUser, [mockItem({ id: 5, status: 'error', type: 'scheduled', draft_status: 'approved' })], '2026-08-01', '2026-08-31');
    const scriptCode = extractScript(html);

    const fetchCalls: { url: string; opts: any }[] = [];
    // The retry endpoint redirects to /admin/publications?message=...&error=0 on success.
    const mockFetch = async (url: string, opts: any) => {
      fetchCalls.push({ url, opts });
      return { ok: true, url: 'http://localhost/admin/publications?message=Publicaci%C3%B3n+reintentada+con+%C3%A9xito&error=0' } as any;
    };

    const { doc } = buildFakeDom();
    const listeners: Record<string, (e: any) => void> = {};
    const docWithListeners = {
      ...doc,
      addEventListener: (type: string, fn: (e: any) => void) => { listeners[type] = fn; },
    };
    const win: any = { location: { reload: () => {} } };
    const run = new Function('window', 'document', 'fetch', scriptCode);
    run(win, docWithListeners, mockFetch);

    // Simulate the delegated document click on a retry button.
    const retryBtn = buildFakeElement('button', {}, { disabled: false, textContent: 'Reintentar' });
    retryBtn.getAttribute = (name: string) => (name === 'data-cal-retry' ? '5' : undefined as any);
    const clickEvent: any = {
      // Selector-aware stub: only the retry selector matches, so the view-switch
      // delegation (also on document click) does not fire for this event.
      target: { closest: (sel: string) => (sel === '[data-cal-retry]' ? retryBtn : null) },
      preventDefault: () => {},
    };
    expect(typeof listeners.click).toBe('function');
    listeners.click(clickEvent);
    await new Promise(r => setTimeout(r, 20));

    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe('/admin/publications/5/retry');
    expect(fetchCalls[0].opts.method).toBe('POST');
    expect(fetchCalls[0].opts.headers['x-csrf-token']).toBeDefined();
    // The button enters its loading state while the request is in flight.
    expect(retryBtn.disabled).toBe(true);
    expect(retryBtn.textContent).not.toBe('Reintentar');
  });

  it('retry surfaces the server error message when the retry fails', async () => {
    const html = socialCalendarPage(mockUser, [mockItem({ id: 6, status: 'error', type: 'scheduled', draft_status: 'approved' })], '2026-08-01', '2026-08-31');
    const scriptCode = extractScript(html);

    const mockFetch = async () => {
      return { ok: true, url: 'http://localhost/admin/publications?message=Error%20al%20reintentar%3A%20token%20expirado&error=1' } as any;
    };

    const { doc } = buildFakeDom();
    const listeners: Record<string, (e: any) => void> = {};
    const docWithListeners = {
      ...doc,
      addEventListener: (type: string, fn: (e: any) => void) => { listeners[type] = fn; },
    };
    const win: any = { location: { reload: () => {} } };
    const run = new Function('window', 'document', 'fetch', scriptCode);
    run(win, docWithListeners, mockFetch);

    const retryBtn = buildFakeElement('button', {}, { disabled: false, textContent: 'Reintentar' });
    retryBtn.getAttribute = (name: string) => (name === 'data-cal-retry' ? '6' : undefined as any);
    listeners.click({
      // Selector-aware stub: only the retry selector matches the delegation.
      target: { closest: (sel: string) => (sel === '[data-cal-retry]' ? retryBtn : null) },
      preventDefault: () => {},
    });
    await new Promise(r => setTimeout(r, 20));

    // The button is restored so the user can retry again.
    expect(retryBtn.disabled).toBe(false);
    expect(retryBtn.textContent).toBe('Reintentar');
  });
});
