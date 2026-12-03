/**
 * tour.test.ts - Unit and integration tests for the Reteia product tour
 *
 * Exercises the tour module (step data, i18n, HTML rendering, overlay markup)
 * and the admin HTTP endpoints that record tour completion. It also verifies
 * that the authenticated page layout injects the tour overlay, script, and
 * restart controls so new users are guided through the panel on first login.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db, getAppSetting, setAppSetting } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';
import {
  getDefaultTourSteps,
  defaultTourStepsEs,
  defaultTourStepsEn,
  renderTourStepHtml,
  buildTourOverlayHtml,
  escapeHtml,
  tourI18n,
  parseTourSteps,
  loadTourSteps,
  TOUR_STEPS_SETTING_KEY,
  type TourStep,
} from './tour';
import { layout, helpCenterPage } from './views';

/**
 * cleanupTestData - Remove test users and tour completion settings.
 *
 * Deletes rows created during tour tests so the test database remains clean
 * between runs. Matches usernames and setting keys with the 'tour-' prefix.
 */
const cleanupTestData = () => {
  db.prepare("DELETE FROM users WHERE username LIKE 'tour-%'").run();
  db.prepare("DELETE FROM app_settings WHERE key LIKE 'tour_completed_%'").run();
  db.prepare("DELETE FROM app_settings WHERE key = ?").run(TOUR_STEPS_SETTING_KEY);
};

// Module-level test state shared across API integration cases.
let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

/**
 * beforeAll - Bootstrap the test application and required environment.
 *
 * Uses an ephemeral port, sets the test environment, and ensures the
 * session and encryption secrets are long enough for the auth layer.
 * Defers importing the app so environment variables are configured first.
 */
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  // Fallback secrets must be >= 32 characters to satisfy the auth module.
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

/**
 * beforeEach - Reset the database and create a fresh authenticated admin.
 *
 * Cleans leftover tour test rows, creates an admin user, attaches a TOTP
 * secret (required by session creation), and refreshes session/CSRF tokens.
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('tour-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('tour-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

/**
 * afterAll - Clean up all tour test data after the suite finishes.
 */
afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Build and send an authenticated request to the test app.
 * @param method - HTTP method (GET, POST, etc.).
 * @param path - URL path, including query string when required.
 * @param body - Optional request body; serialized JSON for POST requests.
 * @returns The Response returned by the app's fetch handler.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      // Include session and CSRF cookies plus the header expected by the CSRF guard.
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
      'Content-Type': 'application/json',
    },
    body,
  }));
}

/**
 * Tour data and i18n - Validate default step definitions, locale selection,
 * required CSS selectors, and HTML escaping utilities.
 */
describe('Tour data and i18n', () => {
  it('exposes default steps in Spanish and English', () => {
    expect(defaultTourStepsEs.length).toBeGreaterThan(0);
    expect(defaultTourStepsEn.length).toBe(defaultTourStepsEs.length);
    expect(defaultTourStepsEs[0].title).toBe('Bienvenido a Reteia');
    expect(defaultTourStepsEn[0].title).toBe('Welcome to Reteia');
  });

  it('getDefaultTourSteps returns steps for the requested locale', () => {
    const es = getDefaultTourSteps('es');
    const en = getDefaultTourSteps('en');
    expect(es[1].title).toBe('Menú lateral');
    expect(en[1].title).toBe('Sidebar');
  });

  it('covers the required tour targets', () => {
    const targets = getDefaultTourSteps('es').map((s) => s.target);
    expect(targets).toContain('body');
    expect(targets).toContain('#sidebar');
    expect(targets).toContain('a[href="/admin/generate"]');
    expect(targets).toContain('a[href="/admin/social-calendar"]');
    expect(targets).toContain('a[href="/admin/review"]');
    expect(targets).toContain('a[href="/admin/analytics"]');
    expect(targets).toContain('.topbar-help-btn');
  });

  it('escapeHtml prevents HTML injection', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

/**
 * Tour step rendering - Validate tooltip HTML generation and the overlay
 * scaffold produced by the tour rendering helpers.
 */
describe('Tour step rendering', () => {
  // Fixture with HTML markup and a script injection payload to verify escaping.
  const step: TourStep = {
    target: '#test',
    title: 'Test <b>title</b>',
    content: 'Test <script>evil</script> content',
    position: 'right',
    action: { label: 'Go', href: '/admin/test' },
  };

  it('renders a tooltip with escaped title and content', () => {
    const html = renderTourStepHtml(step, 0, 3, 'es', false);
    expect(html).toContain('Test &lt;b&gt;title&lt;/b&gt;');
    expect(html).toContain('Test &lt;script&gt;evil&lt;/script&gt; content');
    expect(html).not.toContain('<script>evil</script>');
  });

  it('renders previous disabled on first step', () => {
    const html = renderTourStepHtml(step, 0, 3, 'es', false);
    expect(html).toContain('tour-prev');
    expect(html).toMatch(/tour-prev[^>]*disabled/);
  });

  it('renders finish label on last step', () => {
    const html = renderTourStepHtml(step, 2, 3, 'en', false);
    expect(html).toContain(tourI18n.en.finish);
    expect(html).not.toContain(tourI18n.en.next);
  });

  it('renders compact class on mobile', () => {
    const html = renderTourStepHtml(step, 1, 3, 'es', true);
    expect(html).toContain('tour-tooltip-compact');
  });

  it('renders action link with escaped href', () => {
    const html = renderTourStepHtml(step, 1, 3, 'es', false);
    expect(html).toContain('href="/admin/test"');
    expect(html).toContain('Go');
  });

  it('buildTourOverlayHtml includes overlay, backdrop, highlight and tooltip wrap', () => {
    const html = buildTourOverlayHtml();
    expect(html).toContain('id="tour-overlay"');
    expect(html).toContain('class="tour-backdrop"');
    expect(html).toContain('id="tour-highlight"');
    expect(html).toContain('id="tour-tooltip-wrap"');
    expect(html).toContain('@media (max-width: 768px)');
  });
});

/**
 * Configurable tour steps - Validate parsing and fallback behaviour for
 * app_settings-based tour configuration.
 */
describe('Configurable tour steps', () => {
  it('parseTourSteps returns null for empty or invalid input', () => {
    expect(parseTourSteps(null)).toBeNull();
    expect(parseTourSteps(undefined)).toBeNull();
    expect(parseTourSteps('')).toBeNull();
    expect(parseTourSteps('not json')).toBeNull();
    expect(parseTourSteps('{}')).toBeNull();
  });

  it('parseTourSteps validates required step fields', () => {
    expect(parseTourSteps(JSON.stringify([{ target: '#x', title: 'T', content: 'C' }]))).toHaveLength(1);
    expect(parseTourSteps(JSON.stringify([{ target: '#x', title: 'T' }]))).toBeNull();
    expect(parseTourSteps(JSON.stringify([{ target: '#x', content: 'C' }]))).toBeNull();
    expect(parseTourSteps(JSON.stringify([{ title: 'T', content: 'C' }]))).toBeNull();
  });

  it('parseTourSteps rejects invalid position or action types', () => {
    expect(parseTourSteps(JSON.stringify([{ target: '#x', title: 'T', content: 'C', position: 'invalid' }]))).toBeNull();
    expect(parseTourSteps(JSON.stringify([{ target: '#x', title: 'T', content: 'C', action: { label: 'A', href: 123 } }]))).toBeNull();
  });

  it('loadTourSteps falls back to defaults when no config is provided', () => {
    const steps = loadTourSteps(null, 'en');
    expect(steps.length).toBe(defaultTourStepsEn.length);
    expect(steps[0].title).toBe('Welcome to Reteia');
  });

  it('loadTourSteps uses configured steps when valid', () => {
    const custom = [{ target: '#custom', title: 'Custom', content: 'Step', position: 'top', action: { label: 'Go', href: '/admin/custom' } }];
    const steps = loadTourSteps(JSON.stringify(custom), 'es');
    expect(steps).toHaveLength(1);
    expect(steps[0].title).toBe('Custom');
  });
});

/**
 * Tour completion API - Validate the endpoints that read and write whether
 * a user has completed the product tour.
 */
describe('Tour completion API', () => {
  it('GET /admin/api/tour/completed returns false initially', async () => {
    const res = await authRequest('GET', `/admin/api/tour/completed?userId=${adminUser.id}`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.completed).toBe(false);
  });

  it('POST /admin/api/tour/complete stores completion and GET reflects it', async () => {
    const postRes = await authRequest('POST', '/admin/api/tour/complete', JSON.stringify({ userId: adminUser.id }));
    expect(postRes.status).toBe(200);
    const postData = await postRes.json();
    expect(postData.ok).toBe(true);

    // Completion is persisted as an app_setting keyed by user id.
    expect(getAppSetting(`tour_completed_${adminUser.id}`)).toBe('true');

    const getRes = await authRequest('GET', `/admin/api/tour/completed?userId=${adminUser.id}`);
    expect(getRes.status).toBe(200);
    const getData = await getRes.json();
    expect(getData.completed).toBe(true);
  });

  it('POST /admin/api/tour/complete defaults to current user when userId omitted', async () => {
    const res = await authRequest('POST', '/admin/api/tour/complete', JSON.stringify({}));
    expect(res.status).toBe(200);
    expect(getAppSetting(`tour_completed_${adminUser.id}`)).toBe('true');
  });

  it('GET /admin/api/tour/completed defaults to current user when userId omitted', async () => {
    setAppSetting(`tour_completed_${adminUser.id}`, 'true');
    const res = await authRequest('GET', '/admin/api/tour/completed');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.completed).toBe(true);
  });
});

/**
 * Tour steps API - Validate the endpoint that returns the active tour steps
 * either from app_settings or from the built-in defaults.
 */
describe('Tour steps API', () => {
  it('GET /admin/api/tour/steps returns default Spanish steps', async () => {
    const res = await authRequest('GET', '/admin/api/tour/steps');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.steps.length).toBe(defaultTourStepsEs.length);
    expect(data.steps[0].title).toBe('Bienvenido a Reteia');
    expect(data.source).toBe('default');
  });

  it('GET /admin/api/tour/steps returns English steps when requested', async () => {
    const res = await authRequest('GET', '/admin/api/tour/steps?locale=en');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.steps[0].title).toBe('Welcome to Reteia');
  });

  it('GET /admin/api/tour/steps returns configured steps when present', async () => {
    const custom = [{ target: '#custom', title: 'Paso personalizado', content: 'Contenido', position: 'left' }];
    setAppSetting(TOUR_STEPS_SETTING_KEY, JSON.stringify(custom));
    const res = await authRequest('GET', '/admin/api/tour/steps');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.steps).toHaveLength(1);
    expect(data.steps[0].title).toBe('Paso personalizado');
    expect(data.source).toBe('config');
  });
});

/**
 * Tour UI integration - Validate that authenticated layouts inject tour
 * assets and that the help center and sidebar expose restart controls.
 */
describe('Tour UI integration', () => {
  const user = { username: 'test', role: 'admin' };

  it('layout includes tour overlay and tour script for authenticated users', () => {
    const html = layout('Dashboard', '<div class="card">content</div>', user);
    expect(html).toContain('id="tour-overlay"');
    expect(html).toContain('src="/tour.js"');
    expect(html).toContain('window.startProductTour');
    expect(html).toContain('/admin/api/tour/completed');
  });

  it('layout does not include tour overlay or script for anonymous users', () => {
    const html = layout('Login', '<div>content</div>');
    expect(html).not.toContain('id="tour-overlay"');
    expect(html).not.toContain('src="/tour.js"');
  });

  it('help center page includes restart tour button', () => {
    const html = helpCenterPage(user, {}, []);
    expect(html).toContain('Reiniciar recorrido');
    expect(html).toContain('window.startProductTour');
  });

  it('sidebar includes restart tour button', () => {
    const html = layout('Dashboard', '<div class="card">content</div>', user);
    expect(html).toContain('tour-restart');
    expect(html).toContain('Reiniciar recorrido');
  });

  it('layout embeds configured tour steps when app_settings override exists', () => {
    setAppSetting(TOUR_STEPS_SETTING_KEY, JSON.stringify([{ target: '#custom', title: 'Paso custom', content: 'Cuerpo' }]));
    const html = layout('Dashboard', '<div class="card">content</div>', user);
    expect(html).toContain('"target":"#custom"');
    expect(html).toContain('window.__tourSteps');
    expect(html).toContain('startProductTourWithSteps');
  });
});
