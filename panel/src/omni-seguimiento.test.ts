/**
 * omni-seguimiento.test.ts - Tests del tab Seguimiento y Estudio (CW-191).
 *
 * Cubre:
 * - humanStatus: los 6 mapeos en voseo rioplatense (módulo omni-status.ts).
 * - GET /admin/omni: el tab DEFAULT es Seguimiento (lista unificada de
 *   omni_drafts + publications no linkeadas + handoffs a Mailing Studio),
 *   con filtros por estado y canal vía query string (conservados en los
 *   pills de los otros tabs) y empty state.
 * - GET /admin/omni?tab=estudio: aviso amable con link a /admin/modules
 *   cuando content_studio está OFF; grilla de playbooks embebida cuando ON.
 * - GET /admin/content-studio: 302 a /admin/omni?tab=estudio solo con el
 *   módulo activado; apagado sigue mostrando el aviso actual.
 *
 * Corre sobre la DB de test aislada por worker (test-setup.ts); el LLM está
 * mockeado y la app completa de index.ts solo se usa para el redirect.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import { Hono } from 'hono';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { db, setFeatureOverride } from './db';
import { resetRateLimits } from './security';
import { createUser, createSession, generateTOTPSecret } from './auth';
import { registerOmniRoutes } from './omnichannel-routes';
import { humanStatus } from './omni-status';
import { ensureMailingTemplatesTable } from './mailing-templates-store';
import type { TenantContext } from './tenant';

// === Mock del LLM (la generación masiva no se ejerce acá, pero el módulo
//     se importa al registrar rutas) ===

mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: 'Texto de prueba omnicanal.' }),
  buildSystemPrompt: (content?: string) => content || 'Sos un asistente de prueba.',
  analyzeImageForEditing: async () => ({ success: true, text: 'Imagen de prueba.', provider: 'test', model: 'test' }),
}));

afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

// === App aislada con requireAuth/renderHtml stubbed ===

const RUN = Date.now();
const TENANT = `omnitest-seg-${RUN}`;

function makeCtx(): TenantContext {
  return { tenantId: TENANT, partnerId: null, isOwner: false };
}

function buildApp(ctx: TenantContext) {
  const app = new Hono();
  registerOmniRoutes(
    app as any,
    ((handler: any) => async (c: any) => {
      c.set('tenantContext', ctx);
      return handler(c, { id: 1, username: 'omni-seg-tester', role: 'admin', tenant_id: ctx.tenantId });
    }) as any,
    ((c: any, html: string, status = 200) => c.html(html, status)) as any,
    { scheduler: async () => {} },
  );
  return app;
}

async function get(app: Hono, path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`));
}

function seedOmniDraft(fields: {
  title: string;
  channel: string;
  status?: string;
  scheduledAt?: string | null;
  publicationId?: number | null;
}) {
  db.prepare(`
    INSERT INTO omni_drafts (tenant_id, group_id, brief, channel, title, content, status, scheduled_at, publication_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    TENANT, `seg-group-${RUN}`, 'Brief de prueba', fields.channel, fields.title,
    'Contenido de prueba del borrador omnicanal.', fields.status || 'draft',
    fields.scheduledAt ?? null, fields.publicationId ?? null,
  );
}

beforeAll(() => {
  ensureMailingTemplatesTable();
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING').run(TENANT, TENANT, TENANT);
});

function cleanup() {
  db.prepare('DELETE FROM omni_drafts WHERE tenant_id = ?').run(TENANT);
  db.prepare('DELETE FROM mailing_templates WHERE tenant_id = ? AND tags LIKE ?').run(TENANT, '%omnichannel%');
  db.prepare("DELETE FROM publications WHERE draft_id IN (SELECT id FROM drafts WHERE title LIKE 'OmniSegPub%' OR title LIKE 'OmniSegLinked%')").run();
  db.prepare("DELETE FROM drafts WHERE title LIKE 'OmniSegPub%' OR title LIKE 'OmniSegLinked%'").run();
}

beforeEach(() => {
  cleanup();
  setFeatureOverride('content_studio', false);
});

afterAll(() => {
  cleanup();
  setFeatureOverride('content_studio', false);
  db.prepare('DELETE FROM tenants WHERE id = ?').run(TENANT);
});

// === humanStatus: mapeos en voseo rioplatense ===

describe('humanStatus (omni-status)', () => {
  it('draft → borrador pendiente de aprobación', () => {
    expect(humanStatus('draft')).toBe('📝 Borrador — falta que lo apruebes');
  });

  it('approved → aprobado, a programar', () => {
    expect(humanStatus('approved')).toBe('👍 Aprobado — elegí cuándo sale');
  });

  it('scheduled → programado con fecha y hora en es-AR', () => {
    const text = humanStatus('scheduled', { scheduledAt: '2030-05-04 18:30:00' });
    expect(text).toContain('🕐 Programado para el');
    expect(text).toContain('2030');
    expect(text).toMatch(/a las \d{2}:\d{2}/);
  });

  it('published → publicado', () => {
    expect(humanStatus('published')).toBe('✅ Publicado');
  });

  it('publish_error → falló al publicar, con red cuando hay canal', () => {
    expect(humanStatus('publish_error', { channel: 'instagram' }))
      .toBe('❌ Falló: revisá la conexión de Instagram');
    expect(humanStatus('publish_error')).toBe('❌ Falló al publicar');
  });

  it('handoff → entregado al Mailing Studio', () => {
    expect(humanStatus('handoff')).toBe('📬 Entregado al Mailing Studio');
  });

  it('publications: pending/success/error tienen mapping propio', () => {
    expect(humanStatus('pending')).toBe('🕐 En la cola de publicación');
    expect(humanStatus('success')).toBe('✅ Publicado');
    expect(humanStatus('error', { channel: 'twitter' })).toBe('❌ Falló: revisá la conexión de X');
  });
});

// === Seguimiento: tab default y lista unificada ===

describe('tab Seguimiento (default)', () => {
  it('GET /admin/omni sin tab muestra Seguimiento con empty state', async () => {
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Seguimiento');
    expect(html).toContain('Todavía no creaste nada. ¿Empezamos?');
    expect(html).toContain('/admin/omni?tab=crear');
  });

  it('lista borradores con estado humano y acción Revisar', async () => {
    seedOmniDraft({ title: 'OmniSeg draft X', channel: 'x' });
    seedOmniDraft({ title: 'OmniSeg prog LI', channel: 'linkedin_personal', status: 'scheduled', scheduledAt: '2030-05-04 18:30:00' });
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni');
    const html = await res.text();
    expect(html).toContain('OmniSeg draft X');
    expect(html).toContain('OmniSeg prog LI');
    expect(html).toContain('📝 Borrador — falta que lo apruebes');
    expect(html).toContain('🕐 Programado para el');
    // Acción principal: borrador → Revisar; programado → calendario.
    expect(html).toContain('Revisar');
    expect(html).toContain('/admin/social/calendar');
  });

  it('email con plantilla en Mailing Studio se marca como handoff', async () => {
    seedOmniDraft({ title: 'Email · Promo seguimiento', channel: 'email' });
    db.prepare('INSERT INTO mailing_templates (tenant_id, name, html, tags) VALUES (?, ?, ?, ?)')
      .run(TENANT, 'Email · Promo seguimiento', '<p>Hola</p>', '["omnichannel"]');
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni');
    const html = await res.text();
    expect(html).toContain('📬 Entregado al Mailing Studio');
    expect(html).toContain('/admin/mailing-studio/compose');
  });

  it('publications no linkeadas aparecen una sola vez en la lista', async () => {
    // Draft clásico + publication suelta (no referenciada por omni_drafts).
    const draftRes = db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('OmniSegPub suelto', 'Contenido', 'post', 'approved', ?)").run(TENANT);
    const classicDraftId = Number(draftRes.lastInsertRowid);
    db.prepare("INSERT INTO publications (draft_id, channel, status, scheduled_at) VALUES (?, 'instagram', 'pending', '2030-06-01 10:00:00')")
      .run(classicDraftId);
    // Draft omni con publication linkeada: la publication NO se duplica.
    const pubRes = db.prepare("INSERT INTO publications (draft_id, channel, status, scheduled_at) VALUES (?, 'twitter', 'pending', '2030-06-02 10:00:00')")
      .run(classicDraftId);
    seedOmniDraft({ title: 'OmniSegLinked prog', channel: 'x', status: 'scheduled', scheduledAt: '2030-06-02 10:00:00', publicationId: Number(pubRes.lastInsertRowid) });

    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni');
    const html = await res.text();
    expect(html).toContain('OmniSegPub suelto');
    expect(html).toContain('🕐 En la cola de publicación');
    expect(html).toContain('OmniSegLinked prog');
    // La publication linkeada no aparece como fila propia (solo vía el draft omni).
    const occurrences = html.split('OmniSegLinked prog').length - 1;
    expect(occurrences).toBe(1);
  });

  it('error de publicación se muestra como fallo con la red', async () => {
    const draftRes = db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('OmniSegPub base', 'Contenido', 'post', 'approved', ?)").run(TENANT);
    const pubRes = db.prepare("INSERT INTO publications (draft_id, channel, status, error_message) VALUES (?, 'instagram', 'error', 'token vencido')")
      .run(Number(draftRes.lastInsertRowid));
    seedOmniDraft({ title: 'OmniSeg fallido', channel: 'instagram', status: 'scheduled', publicationId: Number(pubRes.lastInsertRowid) });
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni');
    const html = await res.text();
    expect(html).toContain('❌ Falló: revisá la conexión de Instagram');
  });

  it('filtros por estado y canal se reflejan con option selected', async () => {
    seedOmniDraft({ title: 'OmniSeg draft X', channel: 'x' });
    seedOmniDraft({ title: 'OmniSeg aprobado blog', channel: 'blog', status: 'approved' });
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni?estado=draft&canal=x');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<option value="draft" selected>');
    expect(html).toContain('<option value="x" selected>');
    expect(html).toContain('OmniSeg draft X');
    expect(html).not.toContain('OmniSeg aprobado blog');
    // Los filtros se conservan en los pills de los otros tabs.
    expect(html).toContain('/admin/omni?tab=crear&estado=draft&canal=x');
  });

  it('incluye helpLink de la guía de revisión', async () => {
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni');
    const html = await res.text();
    expect(html).toContain('/admin/help/guides/REVIEW_WORKFLOW.md');
  });
});

// === Estudio: flag content_studio ===

describe('tab Estudio', () => {
  it('módulo OFF: aviso amable con link a /admin/modules (sin 403)', async () => {
    setFeatureOverride('content_studio', false);
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni?tab=estudio');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Módulo no activado');
    expect(html).toContain('/admin/modules');
  });

  it('módulo ON: embebe la grilla de playbooks del Content Studio', async () => {
    setFeatureOverride('content_studio', true);
    const app = buildApp(makeCtx());
    const res = await get(app, '/admin/omni?tab=estudio');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('cs-grid');
    expect(html).toContain('id="cs-skills"');
  });
});

// === Redirect /admin/content-studio (app completa) ===

describe('GET /admin/content-studio (app completa)', () => {
  let fullApp: any;
  let sessionToken: string;
  let csrfToken: string;

  function authRequest(method: string, path: string) {
    return new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
        'x-csrf-token': csrfToken,
      },
    });
  }

  beforeAll(async () => {
    process.env.PORT = '0';
    process.env.NODE_ENV = 'test';
    if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    fullApp = (await import('./index')).app;
  });

  beforeEach(async () => {
    // CW-202: la suite comparte el contador in-memory de rate limiting por IP
    // (admin: 200 req/15min); con ~340 archivos de test, el presupuesto se
    // agota y este archivo recibía 429. Mismo patrón que docs-chat y
    // redteam2-classic-idor: contador limpio por corrida.
    resetRateLimits();
    db.prepare("DELETE FROM users WHERE username = 'omni-seg-admin'").run();
    const user = await createUser('omni-seg-admin', 'TestPass123!', 'admin');
    const secret = generateTOTPSecret('omni-seg-admin');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, user.id);
    const session = await createSession(user);
    sessionToken = session.session;
    csrfToken = session.csrf;
  });

  afterAll(() => {
    db.prepare("DELETE FROM users WHERE username = 'omni-seg-admin'").run();
  });

  it('con módulo activado redirige 302 a /admin/omni?tab=estudio', async () => {
    setFeatureOverride('content_studio', true);
    const res = await fullApp.fetch(authRequest('GET', '/admin/content-studio'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/omni?tab=estudio');
  });

  it('con módulo apagado sigue mostrando el aviso de activación', async () => {
    setFeatureOverride('content_studio', false);
    const res = await fullApp.fetch(authRequest('GET', '/admin/content-studio'));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Módulo no activado');
    expect(html).toContain('/admin/modules');
  });
});
