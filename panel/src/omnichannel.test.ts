/**
 * omnichannel.test.ts - Tests del centro omnicanal (CW-191).
 *
 * Cubre el hub de briefs, la generación por canal con LLM mockeado (con
 * granularidad texto/imagen global y por canal), el flujo de aprobación humana
 * obligatoria, la programación reusando la cola publications existente,
 * imágenes por canal (IA y subida propia), tenant scoping fail-closed y la
 * vista de borradores. No usa APIs externas ni la base de producción: corre
 * sobre la DB de test aislada por worker (test-setup.ts) y el scheduler se
 * inyecta como no-op.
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
import * as actualImageGeneration from './image-generation';
const __realImageGeneration = { ...actualImageGeneration };
import { db } from './db';
import { registerOmniRoutes, OMNI_CHANNELS } from './omnichannel-routes';
import type { TenantContext } from './tenant';

// === Mocks: LLM e imágenes determinísticos ===

let llmSuccess = true;
let llmCalls = 0;
let lastImageNetwork: string | null = null;
let schedulerCalls = 0;

const SOCIAL_JSON = JSON.stringify([
  { network: 'linkedin_personal', angle: 'autoridad', title: 'Post LI', content: 'Contenido de LinkedIn de prueba con buen gancho y #marketing #tech' },
  { network: 'twitter', angle: 'gancho', title: 'Tweet', content: 'Tweet de prueba con gancho fuerte #test' },
  { network: 'facebook_page', angle: 'comunidad', title: 'Post FB', content: 'Post de Facebook de prueba, cercano y conversacional' },
  { network: 'instagram', angle: 'visual', title: 'Caption IG', content: 'Caption de Instagram de prueba con #insta #visual #prueba #canal #omni' },
  { network: 'tiktok', angle: 'video', title: 'TikTok', content: 'Caption de TikTok de prueba, directa al punto' },
]);

mock.module('./llm', () => ({
  generateContent: async (opts: any) => {
    llmCalls++;
    if (!llmSuccess) return { success: false, text: '', error: 'LLM caído' };
    const prompt: string = opts?.prompt || '';
    if (prompt.includes('ARTÍCULO DE BLOG')) return { success: true, text: '# Artículo de prueba\n\nContenido del blog generado para el brief.' };
    if (prompt.includes('EMAIL MARKETING')) return { success: true, text: 'Asunto: Demo omnicanal\n\nCuerpo del email con CTA final.' };
    return { success: true, text: SOCIAL_JSON };
  },
  buildSystemPrompt: (content?: string) => content || 'Sos un asistente de prueba.',
  analyzeImageForEditing: async () => ({ success: true, text: 'Imagen de prueba.', provider: 'test', model: 'test' }),
}));

mock.module('./image-generation', () => ({
  generateImage: async (opts: any) => {
    lastImageNetwork = opts?.network ?? null;
    return { success: true, path: '/static/uploads/test/omni-imagen.png', url: '/static/uploads/test/omni-imagen.png' };
  },
}));

afterAll(() => {
  mock.module('./llm', () => __realLlm);
  mock.module('./image-generation', () => __realImageGeneration);
});

// === App de prueba con requireAuth/renderHtml stubbed ===

const RUN = Date.now();
const TENANT_A = `omnitest-a-${RUN}`;
const TENANT_B = `omnitest-b-${RUN}`;

function makeCtx(tenantId: string | null, isOwner = false): TenantContext {
  return { tenantId, partnerId: null, isOwner };
}

function buildApp(ctx: TenantContext) {
  const app = new Hono();
  registerOmniRoutes(
    app as any,
    ((handler: any) => async (c: any) => {
      c.set('tenantContext', ctx);
      return handler(c, { id: 1, username: 'omni-tester', role: 'admin', tenant_id: ctx.tenantId });
    }) as any,
    ((c: any, html: string, status = 200) => c.html(html, status)) as any,
    { scheduler: async () => { schedulerCalls++; } },
  );
  return app;
}

async function get(app: Hono, path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`));
}

async function post(app: Hono, path: string, form?: Record<string, string> | FormData): Promise<Response> {
  const body = form instanceof FormData ? form : (() => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(form || {})) fd.append(k, v);
    return fd;
  })();
  return app.fetch(new Request(`http://localhost${path}`, { method: 'POST', body }));
}

/** Post con claves repetidas (checkboxes de canales). */
async function postMulti(app: Hono, path: string, fields: Array<[string, string]>): Promise<Response> {
  const fd = new FormData();
  for (const [k, v] of fields) fd.append(k, v);
  return app.fetch(new Request(`http://localhost${path}`, { method: 'POST', body: fd }));
}

function omniRows(tenant: string) {
  return db.prepare('SELECT * FROM omni_drafts WHERE tenant_id = ? ORDER BY id').all(tenant) as any[];
}

function seedAccount(table: string, fields: Record<string, string>) {
  const cols = Object.keys(fields);
  const res = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => fields[c]));
  return Number(res.lastInsertRowid);
}

beforeAll(() => {
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING').run(TENANT_A, TENANT_A, TENANT_A);
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING').run(TENANT_B, TENANT_B, TENANT_B);
  // Tenant A: LinkedIn personal + X conectados. Tenant B: solo Facebook.
  seedAccount('linkedin_accounts', {
    account_type: 'personal', name: 'Omni LI A', linkedin_id: 'li-a', profile_url: 'https://linkedin.com/in/a',
    access_token: 'x', status: 'active', tenant_id: TENANT_A,
  });
  seedAccount('twitter_accounts', {
    name: 'Omni X A', username: 'omnia', access_token: 'x', status: 'active', tenant_id: TENANT_A,
  });
  seedAccount('facebook_accounts', {
    name: 'Omni FB B', page_id: 'fb-b', page_access_token: 'x', status: 'active', tenant_id: TENANT_B,
  });
});

function cleanup() {
  db.prepare("DELETE FROM publications WHERE draft_id IN (SELECT id FROM drafts WHERE title LIKE 'OmniTest%' OR title LIKE 'Post LI%' OR title LIKE 'Email %' OR title LIKE 'Tweet%')").run();
  db.prepare("DELETE FROM drafts WHERE title LIKE 'OmniTest%' OR title LIKE 'Post LI%' OR title LIKE 'Email %' OR title LIKE 'Tweet%'").run();
  db.prepare('DELETE FROM omni_drafts WHERE tenant_id = ? OR tenant_id = ?').run(TENANT_A, TENANT_B);
}

beforeEach(() => {
  cleanup();
  llmSuccess = true;
  llmCalls = 0;
  lastImageNetwork = null;
  schedulerCalls = 0;
});

afterAll(() => {
  cleanup();
  db.prepare("DELETE FROM linkedin_accounts WHERE name = 'Omni LI A'").run();
  db.prepare("DELETE FROM twitter_accounts WHERE name = 'Omni X A'").run();
  db.prepare("DELETE FROM facebook_accounts WHERE name = 'Omni FB B'").run();
  db.prepare('DELETE FROM tenants WHERE id = ? OR id = ?').run(TENANT_A, TENANT_B);
});

const BRIEF = 'Lanzamos un nuevo servicio de monitoreo de red para PyMEs con alertas en tiempo real.';

describe('omnichannel hub', () => {
  it('GET /admin/omni?tab=crear renderiza el brief y el botón de generación', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await get(app, '/admin/omni?tab=crear');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Centro omnicanal');
    expect(html).toContain('name="brief"');
    expect(html).toContain('Generar para todos los canales');
    expect(html).toContain('/admin/omni/generate');
  });

  it('POST /admin/omni/generate rechaza briefs cortos', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', { brief: 'corto' });
    expect(res.status).toBe(400);
    expect(omniRows(TENANT_A).length).toBe(0);
  });
});

describe('generación por canal', () => {
  it('genera drafts solo para canales activos del tenant (conectados + blog + email)', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', { brief: BRIEF, goal: 'notoriedad', tone: 'professional' });
    expect(res.status).toBe(302);
    const rows = omniRows(TENANT_A);
    const channels = rows.map((r) => r.channel).sort();
    // linkedin_personal y x conectados; facebook/instagram/tiktok NO; blog+email siempre.
    expect(channels).toEqual(['blog', 'email', 'linkedin_personal', 'x']);
    for (const row of rows) {
      expect(row.status).toBe('draft');
      expect(row.tenant_id).toBe(TENANT_A);
      expect(row.group_id).toBe(rows[0].group_id);
      expect(row.content.length).toBeGreaterThan(10);
    }
    const byChannel = Object.fromEntries(rows.map((r) => [r.channel, r]));
    expect(byChannel.linkedin_personal.content).toContain('LinkedIn');
    expect(byChannel.x.content).toContain('Tweet');
    expect(byChannel.blog.content).toContain('# Artículo de prueba');
    expect(byChannel.email.content).toContain('Asunto:');
  });

  it('fallo del LLM deja drafts con publish_error en vez de contenido vacío silencioso', async () => {
    llmSuccess = false;
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const rows = omniRows(TENANT_A);
    expect(rows.length).toBe(4);
    expect(rows.every((r) => r.publish_error !== null)).toBe(true);
  });

  it('fail-closed: el tenant B no ve los drafts del tenant A', async () => {
    const appA = buildApp(makeCtx(TENANT_A));
    await post(appA, '/admin/omni/generate', { brief: BRIEF });
    const appB = buildApp(makeCtx(TENANT_B));
    const res = await get(appB, '/admin/omni/drafts');
    const html = await res.text();
    expect(html).not.toContain('Tweet de prueba');
    expect(omniRows(TENANT_B).length).toBe(0);
  });
});

describe('flujo de aprobación y programación', () => {
  async function generateAndApprove(channel: string): Promise<number> {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const row = omniRows(TENANT_A).find((r) => r.channel === channel)!;
    await post(app, `/admin/omni/drafts/${row.id}/approve`);
    return row.id;
  }

  it('aprobar cambia draft → approved y sin contenido no se puede aprobar', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const row = omniRows(TENANT_A).find((r) => r.channel === 'x')!;
    const res = await post(app, `/admin/omni/drafts/${row.id}/approve`);
    expect(res.status).toBe(302);
    expect(db.prepare('SELECT status FROM omni_drafts WHERE id = ?').get(row.id)).toEqual({ status: 'approved' });

    db.prepare("UPDATE omni_drafts SET content = '', status = 'draft' WHERE id = ?").run(row.id);
    await post(app, `/admin/omni/drafts/${row.id}/approve`);
    expect(db.prepare('SELECT status FROM omni_drafts WHERE id = ?').get(row.id)).toEqual({ status: 'draft' });
  });

  it('schedule sin aprobación no encola nada', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const res = await postMulti(app, '/admin/omni/schedule', [['channels', 'x'], ['scheduled_at', '2030-01-01T10:00']]);
    expect(res.status).toBe(302);
    expect(schedulerCalls).toBe(0);
    const pubs = db.prepare(`
      SELECT p.* FROM publications p JOIN drafts d ON d.id = p.draft_id
      WHERE d.network = 'twitter' AND p.status = 'pending'
    `).all();
    expect(pubs.length).toBe(0);
  });

  it('schedule de canal conectado encola en publications (cola existente) y marca scheduled', async () => {
    const id = await generateAndApprove('x');
    const app = buildApp(makeCtx(TENANT_A));
    const res = await postMulti(app, '/admin/omni/schedule', [['channels', 'x'], ['scheduled_at', '2030-01-01T10:00']]);
    expect(res.status).toBe(302);
    expect(schedulerCalls).toBe(1);

    const draft = db.prepare('SELECT * FROM omni_drafts WHERE id = ?').get(id) as any;
    expect(draft.status).toBe('scheduled');
    expect(draft.scheduled_at).toBe('2030-01-01 10:00:00');
    expect(draft.publication_id).not.toBeNull();
    expect(draft.draft_id).not.toBeNull();
    expect(draft.publish_error).toBeNull();

    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(draft.publication_id) as any;
    expect(pub.status).toBe('pending');
    expect(pub.channel).toBe('twitter');
    expect(pub.scheduled_at).toBe('2030-01-01 10:00:00');
    const account = db.prepare('SELECT * FROM twitter_accounts WHERE name = ?').get('Omni X A') as any;
    expect(pub.account_id).toBe(account.id);

    // El draft real quedó aprobado con la red correcta para el scheduler.
    const realDraft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draft.draft_id) as any;
    expect(realDraft.network).toBe('twitter');
    expect(realDraft.status).toBe('approved');
  });

  it('publicar ahora usa scheduled_at = ahora (normalizado naive UTC)', async () => {
    const id = await generateAndApprove('linkedin_personal');
    const app = buildApp(makeCtx(TENANT_A));
    const before = Date.now();
    await postMulti(app, '/admin/omni/schedule', [['channels', 'linkedin_personal'], ['publish_now', '1']]);
    const draft = db.prepare('SELECT * FROM omni_drafts WHERE id = ?').get(id) as any;
    expect(draft.status).toBe('scheduled');
    const when = new Date(draft.scheduled_at.replace(' ', 'T') + 'Z').getTime();
    expect(when).toBeGreaterThanOrEqual(before - 60_000);
    expect(when).toBeLessThanOrEqual(Date.now() + 60_000);
    const pub = db.prepare('SELECT status FROM publications WHERE id = ?').get(draft.publication_id) as any;
    expect(pub.status).toBe('pending');
  });

  it('canal sin conectar: queda scheduled con publish_error y sin publication', async () => {
    // Draft aprobado manual para facebook (tenant A no lo tiene conectado).
    db.prepare(`
      INSERT INTO omni_drafts (tenant_id, group_id, brief, channel, title, content, status)
      VALUES (?, 'g-manual', ?, 'facebook', 'OmniTest FB', 'Contenido FB aprobado', 'approved')
    `).run(TENANT_A, BRIEF);
    const app = buildApp(makeCtx(TENANT_A));
    await postMulti(app, '/admin/omni/schedule', [['channels', 'facebook'], ['scheduled_at', '2030-01-01T10:00']]);
    const row = omniRows(TENANT_A).find((r) => r.channel === 'facebook')!;
    expect(row.status).toBe('scheduled');
    expect(row.publish_error).toContain('Falta conectar');
    expect(row.publication_id).toBeNull();
    expect(schedulerCalls).toBe(0);
  });

  it('email nunca se agenda: queda como borrador para Mailing Studio', async () => {
    const id = await generateAndApprove('email');
    const app = buildApp(makeCtx(TENANT_A));
    await postMulti(app, '/admin/omni/schedule', [['channels', 'email'], ['scheduled_at', '2030-01-01T10:00']]);
    const draft = db.prepare('SELECT * FROM omni_drafts WHERE id = ?').get(id) as any;
    expect(draft.publication_id).toBeNull();
    expect(draft.publish_error).toContain('Mailing Studio');
    const pubs = db.prepare(`
      SELECT p.* FROM publications p JOIN drafts d ON d.id = p.draft_id WHERE d.network = 'email'
    `).all();
    expect(pubs.length).toBe(0);
  });

  it('tenant B puede programar facebook con SU cuenta (fail-closed a favor del tenant correcto)', async () => {
    const appB = buildApp(makeCtx(TENANT_B));
    await post(appB, '/admin/omni/generate', { brief: BRIEF });
    const row = omniRows(TENANT_B).find((r) => r.channel === 'facebook')!;
    await post(appB, `/admin/omni/drafts/${row.id}/approve`);
    await postMulti(appB, '/admin/omni/schedule', [['channels', 'facebook'], ['publish_now', '1']]);
    const draft = db.prepare('SELECT * FROM omni_drafts WHERE id = ?').get(row.id) as any;
    expect(draft.status).toBe('scheduled');
    expect(draft.publish_error).toBeNull();
    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(draft.publication_id) as any;
    expect(pub.channel).toBe('facebook_page');
  });

  it('reschedule actualiza omni_drafts y publications', async () => {
    const id = await generateAndApprove('x');
    const app = buildApp(makeCtx(TENANT_A));
    await postMulti(app, '/admin/omni/schedule', [['channels', 'x'], ['scheduled_at', '2030-01-01T10:00']]);
    const res = await post(app, `/admin/omni/drafts/${id}/reschedule`, { scheduled_at: '2031-06-15T18:30' });
    expect(res.status).toBe(302);
    const draft = db.prepare('SELECT * FROM omni_drafts WHERE id = ?').get(id) as any;
    expect(draft.scheduled_at).toBe('2031-06-15 18:30:00');
    const pub = db.prepare('SELECT scheduled_at FROM publications WHERE id = ?').get(draft.publication_id) as any;
    expect(pub.scheduled_at).toBe('2031-06-15 18:30:00');
  });
});

describe('imágenes por canal', () => {
  it('genera imagen con el ratio de la red y guarda la URL', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const row = omniRows(TENANT_A).find((r) => r.channel === 'instagram')!;
    expect(row).toBeUndefined(); // IG no conectado en tenant A

    const li = omniRows(TENANT_A).find((r) => r.channel === 'linkedin_personal')!;
    const res = await post(app, `/admin/omni/drafts/${li.id}/image`);
    expect(res.status).toBe(302);
    expect(lastImageNetwork).toBe('linkedin');
    const updated = db.prepare('SELECT image_url FROM omni_drafts WHERE id = ?').get(li.id) as any;
    expect(updated.image_url).toBe('/static/uploads/test/omni-imagen.png');
  });

  it('permite subir imagen propia por canal', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const x = omniRows(TENANT_A).find((r) => r.channel === 'x')!;
    const fd = new FormData();
    fd.append('file', new File([new Uint8Array([137, 80, 78, 71])], 'omni.png', { type: 'image/png' }));
    const res = await post(app, `/admin/omni/drafts/${x.id}/upload`, fd);
    expect(res.status).toBe(302);
    const updated = db.prepare('SELECT image_url FROM omni_drafts WHERE id = ?').get(x.id) as any;
    expect(updated.image_url).toMatch(/^\/static\/uploads\/image\/omni-/);
  });
});

describe('editor y borradores', () => {
  it('editor muestra contador de caracteres con el límite del canal', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const x = omniRows(TENANT_A).find((r) => r.channel === 'x')!;
    const res = await get(app, `/admin/omni/drafts/${x.id}/edit`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-maxlen="280"');
    expect(html).toContain('omni-count');
    expect(html).toContain('Aprobar contenido');
  });

  it('editar guarda título y contenido', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const blog = omniRows(TENANT_A).find((r) => r.channel === 'blog')!;
    const res = await post(app, `/admin/omni/drafts/${blog.id}/edit`, {
      title: 'OmniTest título editado',
      content: 'Contenido editado del artículo.',
    });
    expect(res.status).toBe(302);
    const updated = db.prepare('SELECT title, content FROM omni_drafts WHERE id = ?').get(blog.id) as any;
    expect(updated.title).toBe('OmniTest título editado');
    expect(updated.content).toBe('Contenido editado del artículo.');
  });

  it('no se puede editar un draft de otro tenant (404 fail-closed)', async () => {
    const appA = buildApp(makeCtx(TENANT_A));
    await post(appA, '/admin/omni/generate', { brief: BRIEF });
    const rowA = omniRows(TENANT_A)[0];
    const appB = buildApp(makeCtx(TENANT_B));
    const res = await get(appB, `/admin/omni/drafts/${rowA.id}/edit`);
    expect(res.status).toBe(404);
    const resPost = await post(appB, `/admin/omni/drafts/${rowA.id}/delete`);
    expect(resPost.status).toBe(302);
    expect(db.prepare('SELECT id FROM omni_drafts WHERE id = ?').get(rowA.id)).not.toBeNull();
  });

  it('eliminar borra el draft del tenant', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const row = omniRows(TENANT_A)[0];
    const res = await post(app, `/admin/omni/drafts/${row.id}/delete`);
    expect(res.status).toBe(302);
    expect(db.prepare('SELECT id FROM omni_drafts WHERE id = ?').get(row.id)).toBeNull();
  });

  it('la lista de borradores filtra por canal y estado', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', { brief: BRIEF });
    const res = await get(app, '/admin/omni/drafts?channel=blog&status=draft');
    const html = await res.text();
    expect(html).toContain('Blog');
    expect(html).not.toContain('>X / Twitter</td>');
    expect(html).toContain('Programar publicación');
  });

  it('OMNI_CHANNELS define los 8 canales del brief', () => {
    expect(OMNI_CHANNELS.map((c) => c.key)).toEqual([
      'linkedin_personal', 'linkedin_page', 'x', 'facebook', 'instagram', 'tiktok', 'blog', 'email',
    ]);
  });
});

describe('granularidad por canal (qué generamos)', () => {
  // Simula el formulario del hub: sentinel + canales activos del tenant A tildados.
  const ACTIVE_A = ['linkedin_personal', 'x', 'blog', 'email'];
  function genForm(extra: Record<string, string> = {}): Record<string, string> {
    const form: Record<string, string> = { brief: BRIEF, channels_present: '1' };
    for (const ch of ACTIVE_A) form[`ch_${ch}`] = '1';
    return { ...form, ...extra };
  }

  it('el hub muestra el grupo "¿Qué generamos por canal?" con checkboxes globales y por canal', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await get(app, '/admin/omni?tab=crear');
    const html = await res.text();
    expect(html).toContain('¿Qué generamos por canal?');
    expect(html).toContain('name="gen_text"');
    expect(html).toContain('name="gen_image"');
    expect(html).toContain('name="channels_present"');
    expect(html).toContain('name="ch_linkedin_personal"');
    expect(html).toContain('name="text_x"');
    expect(html).toContain('name="image_x"');
    expect(html).toContain('name="text_blog_custom"');
  });

  it('texto solo: genera contenido sin imágenes', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', genForm({ gen_text: '1' }));
    expect(res.status).toBe(302);
    const rows = omniRows(TENANT_A);
    expect(rows.length).toBe(4);
    for (const row of rows) {
      expect(row.content.length).toBeGreaterThan(10);
      expect(row.image_url).toBeNull();
    }
    expect(llmCalls).toBeGreaterThan(0);
    expect(lastImageNetwork).toBeNull();
  });

  it('imagen solo: crea drafts vacíos con aviso, sin llamar al LLM de texto', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', genForm({ gen_image: '1' }));
    expect(res.status).toBe(302);
    expect(llmCalls).toBe(0);
    const rows = omniRows(TENANT_A);
    expect(rows.length).toBe(4);
    const byChannel = Object.fromEntries(rows.map((r) => [r.channel, r]));
    for (const row of rows) {
      expect(row.content).toBe('');
      expect(row.publish_error).toContain('Sin texto generado — escribilo a mano.');
    }
    // linkedin_personal, x y blog tienen imageNetwork; email no.
    expect(byChannel.linkedin_personal.image_url).toBe('/static/uploads/test/omni-imagen.png');
    expect(byChannel.x.image_url).toBe('/static/uploads/test/omni-imagen.png');
    expect(byChannel.blog.image_url).toBe('/static/uploads/test/omni-imagen.png');
    expect(byChannel.email.image_url).toBeNull();
    expect(lastImageNetwork).toBe('blog'); // último canal con imagen en el orden
  });

  it('override por canal: imagen global apagada pero X la pide explícitamente', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', genForm({
      gen_text: '1',
      image_x_custom: '1',
      image_x: '1',
    }));
    expect(res.status).toBe(302);
    const rows = omniRows(TENANT_A);
    const byChannel = Object.fromEntries(rows.map((r) => [r.channel, r]));
    expect(byChannel.x.image_url).toBe('/static/uploads/test/omni-imagen.png');
    expect(byChannel.linkedin_personal.image_url).toBeNull();
    expect(byChannel.blog.image_url).toBeNull();
    for (const row of rows) expect(row.content.length).toBeGreaterThan(10);
  });

  it('override por canal: texto global prendido pero X lo apaga explícitamente', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', genForm({
      gen_text: '1',
      text_x_custom: '1', // text_x ausente = mini-checkbox destildado
    }));
    expect(res.status).toBe(302);
    const rows = omniRows(TENANT_A);
    const byChannel = Object.fromEntries(rows.map((r) => [r.channel, r]));
    expect(byChannel.x.content).toBe('');
    expect(byChannel.x.publish_error).toContain('Sin texto generado');
    expect(byChannel.linkedin_personal.content).toContain('LinkedIn');
    expect(byChannel.blog.content).toContain('# Artículo de prueba');
  });

  it('nada tildado en "qué generamos" → error de validación', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', genForm());
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Elegí al menos texto o imagen');
    expect(omniRows(TENANT_A).length).toBe(0);
  });

  it('canal desmarcado no se genera', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const form = genForm({ gen_text: '1' });
    delete form.ch_blog;
    delete form.ch_email;
    const res = await post(app, '/admin/omni/generate', form);
    expect(res.status).toBe(302);
    expect(omniRows(TENANT_A).map((r) => r.channel).sort()).toEqual(['linkedin_personal', 'x']);
  });

  it('draft vacío (imagen solo) no se puede aprobar', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', genForm({ gen_image: '1' }));
    const row = omniRows(TENANT_A).find((r) => r.channel === 'x')!;
    expect(row.content).toBe('');
    const res = await post(app, `/admin/omni/drafts/${row.id}/approve`);
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(decodeURIComponent(location)).toContain('No se puede aprobar un borrador vacío.');
    expect(db.prepare('SELECT status FROM omni_drafts WHERE id = ?').get(row.id)).toEqual({ status: 'draft' });
  });

  it('editor: "Generar texto con IA" completa un draft que solo tenía imagen', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    await post(app, '/admin/omni/generate', genForm({ gen_image: '1' }));
    const row = omniRows(TENANT_A).find((r) => r.channel === 'x')!;
    expect(row.content).toBe('');

    const editor = await get(app, `/admin/omni/drafts/${row.id}/edit`);
    const html = await editor.text();
    expect(html).toContain('Generar texto con IA');
    expect(html).toContain('Sin texto generado — escribilo a mano.');

    const res = await post(app, `/admin/omni/drafts/${row.id}/text`);
    expect(res.status).toBe(302);
    const updated = db.prepare('SELECT content, publish_error FROM omni_drafts WHERE id = ?').get(row.id) as any;
    expect(updated.content).toContain('Tweet');
    expect(updated.publish_error).toBeNull();
  });

  it('texto + imagen: genera ambos en el mismo pedido', async () => {
    const app = buildApp(makeCtx(TENANT_A));
    const res = await post(app, '/admin/omni/generate', genForm({ gen_text: '1', gen_image: '1' }));
    expect(res.status).toBe(302);
    const rows = omniRows(TENANT_A);
    for (const row of rows) {
      expect(row.content.length).toBeGreaterThan(10);
    }
    const byChannel = Object.fromEntries(rows.map((r) => [r.channel, r]));
    expect(byChannel.linkedin_personal.image_url).toBe('/static/uploads/test/omni-imagen.png');
    expect(byChannel.x.image_url).toBe('/static/uploads/test/omni-imagen.png');
    expect(byChannel.blog.image_url).toBe('/static/uploads/test/omni-imagen.png');
    expect(byChannel.email.image_url).toBeNull(); // email no tiene imageNetwork
  });
});
