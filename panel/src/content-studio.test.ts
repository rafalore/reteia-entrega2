/**
 * content-studio.test.ts - Tests del módulo Content Studio (CW-186).
 *
 * Cubre: los 13 playbooks de especialista (ids kebab-case únicos, voseo,
 * cero georreferencia, flags caption), el runner (validación de entrada,
 * prompt con brief/voz de marca/datos de cuenta, persistencia completada y
 * fallida), la cadena de fallback REAL del router LLM (primer proveedor cae,
 * el segundo responde) y las 3 rutas /admin/api/content-studio/* (redirect
 * sin sesión, 403 con toggle OFF, run/history/to-draft, aislamiento
 * cross-tenant fail-closed).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, mock } from 'bun:test';

beforeAll(() => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

// Mock del LLM antes de importar el app. Por defecto delega en el router REAL
// de llm.ts (lo usa el test de cadena de fallback con executor inyectado); los
// tests de rutas instalan un stub determinístico via llmStub.
const seenLlmCalls: { prompt: string; system: string; maxTokens?: number }[] = [];
let llmStub: ((opts: any) => Promise<any>) | null = null;
// Cache-bust: instancia REAL de llm.ts, separada del mock que se registra
// abajo (si no, actualLlm.generateContent terminaria siendo el propio mock).
const actualLlm = await import(`./llm?cs-studio=${Date.now()}`);
mock.module('./llm', () => ({
  ...actualLlm,
  generateContent: async (opts: any) => {
    seenLlmCalls.push({ prompt: opts.prompt || '', system: opts.system || '', maxTokens: opts.maxTokens });
    if (llmStub) return llmStub(opts);
    return actualLlm.generateContent(opts);
  },
}));

const { app } = await import('./index');
const cs = await import('./content-studio');
const {
  db, setFeatureOverride, clearFeatureOverrides,
  createLlmConfig, getDraftById, createInstagramAccount,
} = await import('./db');
const { createBrandVoiceProfile } = await import('./brand-voice');
const { createUser, createSession, generateTOTPSecret } = await import('./auth');

const TENANT_A = 'cs-tenant-a';
let ownerSession = '';
let ownerCsrf = '';
let tenantSession = '';
let tenantCsrf = '';

function authRequest(session: string, csrf: string, method: string, path: string, body?: any) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }));
}

const ownerReq = (method: string, path: string, body?: any) => authRequest(ownerSession, ownerCsrf, method, path, body);
const tenantReq = (method: string, path: string, body?: any) => authRequest(tenantSession, tenantCsrf, method, path, body);

beforeEach(async () => {
  db.exec('DELETE FROM content_studio_runs');
  db.exec('DELETE FROM drafts WHERE title LIKE "%Content Studio%"');
  db.exec("DELETE FROM users WHERE username IN ('cs-owner', 'cs-user-a')");
  seenLlmCalls.length = 0;
  llmStub = async () => ({ success: true, text: 'Texto de prueba del estudio.', provider: 'fake', model: 'fake-model' });

  const owner = await createUser('cs-owner', 'TestPass123!', 'admin', undefined, true);
  db.prepare('UPDATE users SET tenant_id = NULL WHERE id = ?').run(owner.id);
  const ownerSecret = generateTOTPSecret('cs-owner');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(ownerSecret.base32, owner.id);
  const ownerRow = db.prepare('SELECT * FROM users WHERE id = ?').get(owner.id) as any;
  const s1 = await createSession(ownerRow);
  ownerSession = s1.session;
  ownerCsrf = s1.csrf;

  const userA = await createUser('cs-user-a', 'TestPass123!', 'admin', undefined, true, TENANT_A);
  const secretA = generateTOTPSecret('cs-user-a');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secretA.base32, userA.id);
  const s2 = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userA.id) as any);
  tenantSession = s2.session;
  tenantCsrf = s2.csrf;
});

afterEach(() => {
  clearFeatureOverrides();
  llmStub = null;
});

/**
 * Playbooks: 13 especialistas con identidad propia.
 */
describe('content-studio: playbooks', () => {
  it('expone 13 skills con ids kebab-case unicos', () => {
    expect(cs.CONTENT_STUDIO_SKILLS.length).toBe(13);
    const ids = cs.CONTENT_STUDIO_SKILLS.map((s) => s.id);
    expect(new Set(ids).size).toBe(13);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(cs.getContentStudioSkill('ideas')?.label).toBeTruthy();
    expect(cs.getContentStudioSkill('no-existe')).toBeUndefined();
  });

  it('ningun playbook menciona lugares (cero georreferencia)', () => {
    const banned = /\b(argentina|paraguay|uruguay|chile|bolivia|brasil|salta|jujuy|tucum[aá]n|mendoza|c[oó]rdoba|rosario|buenos aires|asunci[oó]n|madrid|barcelona|mexico|m[eé]xico|espa[nñ]a|latinoam[eé]rica)\b/i;
    for (const skill of cs.CONTENT_STUDIO_SKILLS) {
      const text = `${skill.id} ${skill.label} ${skill.tagline}\n${skill.system}\n${skill.ask}`;
      expect(banned.test(text), `georreferencia en ${skill.id}`).toBe(false);
    }
  });

  it('todos los playbooks piden en voseo rioplatense', () => {
    for (const skill of cs.CONTENT_STUDIO_SKILLS) {
      // imperativo voseo con tilde (escribí, generá, prepará, optimizá, ...)
      expect(skill.ask).toMatch(/[áéíó](?=[\s.,;:!?]|$)/);
      expect(skill.system.toLowerCase()).toContain('vos');
    }
  });

  it('solo hooks y feed marcan caption: true', () => {
    for (const skill of cs.CONTENT_STUDIO_SKILLS) {
      expect(skill.caption).toBe(skill.id === 'hooks' || skill.id === 'feed');
    }
  });
});

/**
 * Runner: validación, prompt, persistencia.
 */
describe('content-studio: runner', () => {
  it('rechaza skillId desconocido (ContentStudioInputError)', async () => {
    await expect(cs.runContentStudioSkill({ skillId: 'no-existe' }))
      .rejects.toThrow(cs.ContentStudioInputError);
  });

  it('rechaza accountId inexistente (ContentStudioInputError)', async () => {
    await expect(cs.runContentStudioSkill({ skillId: 'ideas', accountId: 999999 }))
      .rejects.toThrow(cs.ContentStudioInputError);
  });

  it('arma el prompt con brief y persiste la corrida completada', async () => {
    let captured: any = null;
    const { run } = await cs.runContentStudioSkill({
      skillId: 'guiones',
      brief: 'WiFi 7 para pymes',
      tenantId: 'default',
      generateFn: async (opts) => {
        captured = opts;
        return { success: true, text: 'GUION: prueba', provider: 'fakeprov', model: 'm' };
      },
    });
    expect(run.status).toBe('completed');
    expect(run.output).toBe('GUION: prueba');
    expect(run.provider).toBe('fakeprov');
    expect(run.skill_id).toBe('guiones');
    expect(run.tenant_id).toBe('default');
    expect(captured.system).toContain('guionista');
    expect(captured.maxTokens).toBe(2500);
    expect(captured.prompt).toContain('WiFi 7 para pymes');
    expect(captured.prompt).toContain('guion');
    const persisted = cs.listContentStudioRuns();
    expect(persisted.length).toBe(1);
    expect(persisted[0].id).toBe(run.id);
  });

  it('incluye la voz de marca activa en el prompt', async () => {
    db.exec('DELETE FROM brand_voice_profiles');
    createBrandVoiceProfile({ name: 'Voz prueba CS', tone_words: ['cercana', 'directa'], is_active: true, tenant_id: 'default' });
    let captured: any = null;
    await cs.runContentStudioSkill({
      skillId: 'feed',
      tenantId: 'default',
      generateFn: async (opts) => {
        captured = opts;
        return { success: true, text: 'caption de prueba', provider: 'fake', model: 'm' };
      },
    });
    expect(captured.prompt).toContain('VOZ DE MARCA');
    expect(captured.prompt).toContain('cercana');
  });

  it('incluye datos reales de la cuenta (audience insights, sin paises)', async () => {
    const onlineFollowers = new Array(168).fill(0);
    onlineFollowers[2 * 24 + 18] = 90; // miércoles 18:00 pico
    createInstagramAccount({
      name: 'Cuenta Prueba CS',
      instagramId: 'ig-cs-1',
      metadata: {
        username: 'pruebaweb',
        audienceInsights: {
          fetchedAt: '2026-10-20',
          onlineFollowers,
          demographics: { ageGender: { '25-34,M': 40, '25-34,F': 30, '35-44,M': 15 } },
        },
      },
    }, true);
    const account = db.prepare("SELECT * FROM instagram_accounts WHERE instagram_id = 'ig-cs-1'").get() as any;
    let captured: any = null;
    await cs.runContentStudioSkill({
      skillId: 'analisis',
      accountId: account.id,
      tenantId: 'default',
      generateFn: async (opts) => {
        captured = opts;
        return { success: true, text: 'diagnóstico de prueba', provider: 'fake', model: 'm' };
      },
    });
    expect(captured.prompt).toContain('@pruebaweb');
    expect(captured.prompt).toContain('Mejores horarios');
    expect(captured.prompt).toContain('miércoles 18:00');
    expect(captured.prompt).toContain('25-34,M');
    // cero georreferencia: el desglose demografico se lista solo por edad/genero
    expect(captured.prompt).toContain('edad/género');
    expect(captured.prompt).not.toContain('demographics');
  });

  it('persiste la corrida fallida con su error', async () => {
    const { run } = await cs.runContentStudioSkill({
      skillId: 'ideas',
      tenantId: 'default',
      generateFn: async () => ({ success: false, text: '', provider: 'fake', model: 'm', error: 'Boom de prueba' }),
    });
    expect(run.status).toBe('failed');
    expect(run.error).toBe('Boom de prueba');
    expect(run.output).toBe('');
    const persisted = cs.getContentStudioRun(run.id);
    expect(persisted?.status).toBe('failed');
  });
});

/**
 * Cadena de fallback REAL: primer proveedor caído, segundo responde.
 */
describe('content-studio: cadena de fallback (router real)', () => {
  it('recae en el segundo proveedor cuando el primero falla', async () => {
    db.prepare('UPDATE llm_configs SET is_active = 0').run();
    createLlmConfig('cs-fail', 'Proveedor falla', 'modelo-x', undefined, undefined, undefined, undefined, false, true, false, null, 1000, 0);
    createLlmConfig('cs-ok', 'Proveedor ok', 'modelo-y', undefined, undefined, undefined, undefined, false, true, false, null, 1000, 0);
    // El guard local (Ollama) no responde en CI: se desactiva solo para este
    // test y se restaura despues (mismo patron que guardrails.test.ts).
    const { saveGuardrailConfig, getGuardrailConfig } = await import('./guardrails');
    const prevCfg = getGuardrailConfig();
    saveGuardrailConfig({ ...prevCfg, enabled: false, ollamaEnabled: false });
    actualLlm.__setProviderExecutorForTest(async (provider: any) => {
      if (provider.name === 'Proveedor falla') {
        return { success: false, text: '', model: '', error: 'proveedor caído' };
      }
      return { success: true, text: 'Respuesta del proveedor de respaldo', model: 'modelo-y' };
    });
    llmStub = (opts: any) => actualLlm.generateContent(opts);
    try {
      const { run } = await cs.runContentStudioSkill({ skillId: 'ideas', tenantId: 'default' });
      expect(run.status).toBe('completed');
      expect(run.output).toContain('proveedor de respaldo');
      expect(run.provider).toBe('Proveedor ok');
      expect(run.error).toBeNull();
    } finally {
      saveGuardrailConfig(prevCfg);
      actualLlm.__setProviderExecutorForTest(undefined);
      llmStub = null;
      db.prepare("DELETE FROM llm_configs WHERE provider IN ('cs-fail', 'cs-ok')").run();
    }
  });
});

/**
 * Rutas API: gating, run, history y to-draft.
 */
describe('content-studio: rutas API', () => {
  it('sin sesión redirige al login (302)', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/api/content-studio/history'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/login');
  });

  it('toggle OFF: 403 en run, history y to-draft', async () => {
    const r1 = await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'ideas' });
    expect(r1.status).toBe(403);
    const r2 = await ownerReq('GET', '/admin/api/content-studio/history');
    expect(r2.status).toBe(403);
    const r3 = await ownerReq('POST', '/admin/api/content-studio/1/to-draft');
    expect(r3.status).toBe(403);
  });

  it('run: 200 con la corrida completada y body del contrato', async () => {
    setFeatureOverride('content_studio', true);
    const res = await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'guiones', brief: 'WiFi 7' });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.run.id).toBeGreaterThan(0);
    expect(body.run.skillId).toBe('guiones');
    expect(body.run.status).toBe('completed');
    expect(body.run.output).toContain('Texto de prueba del estudio.');
    expect(body.run.createdAt).toBeTruthy();
    // el prompt llegó al LLM con el brief y el system del playbook
    expect(seenLlmCalls.length).toBe(1);
    expect(seenLlmCalls[0].prompt).toContain('WiFi 7');
    expect(seenLlmCalls[0].system).toContain('guionista');
  });

  it('run: 400 con skillId desconocido y con accountId inexistente', async () => {
    setFeatureOverride('content_studio', true);
    const r1 = await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'nope' });
    expect(r1.status).toBe(400);
    expect((await r1.json() as any).error).toBeTruthy();
    const r2 = await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'ideas', accountId: 999999 });
    expect(r2.status).toBe(400);
  });

  it('run: 502 cuando la IA falla (y la corrida queda persistida como failed)', async () => {
    setFeatureOverride('content_studio', true);
    llmStub = async () => ({ success: false, text: '', provider: 'fake', model: 'm', error: 'Sin respuesta del modelo' });
    const res = await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'ideas' });
    expect(res.status).toBe(502);
    expect((await res.json() as any).error).toBeTruthy();
    const runs = cs.listContentStudioRuns();
    expect(runs.length).toBe(1);
    expect(runs[0].status).toBe('failed');
  });

  it('history: aislado por tenant (el owner ve todo, el tenant solo lo suyo)', async () => {
    setFeatureOverride('content_studio', true);
    await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'guiones' });
    await tenantReq('POST', '/admin/api/content-studio/run', { skillId: 'comentarios' });

    const ownerRes = await ownerReq('GET', '/admin/api/content-studio/history');
    expect(ownerRes.status).toBe(200);
    const ownerRuns = (await ownerRes.json() as any).runs;
    expect(ownerRuns.length).toBe(2);

    const tenantRes = await tenantReq('GET', '/admin/api/content-studio/history');
    expect(tenantRes.status).toBe(200);
    const tenantRuns = (await tenantRes.json() as any).runs;
    expect(tenantRuns.length).toBe(1);
    expect(tenantRuns[0].skillId).toBe('comentarios');
    expect(tenantRuns[0].tenantId).toBeUndefined(); // el contrato no expone tenantId
    const raw = db.prepare('SELECT tenant_id FROM content_studio_runs WHERE id = ?').get(tenantRuns[0].id) as any;
    expect(raw.tenant_id).toBe(TENANT_A);
  });

  it('to-draft: crea borrador pending real y lo linkea a la corrida', async () => {
    setFeatureOverride('content_studio', true);
    const runRes = await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'hooks' });
    const { run } = await runRes.json() as any;
    const res = await ownerReq('POST', `/admin/api/content-studio/${run.id}/to-draft`);
    expect(res.status).toBe(200);
    const { draftId } = await res.json() as any;
    expect(draftId).toBeGreaterThan(0);
    const draft = getDraftById(draftId);
    expect(draft).toBeDefined();
    expect(draft!.content).toContain('Texto de prueba del estudio.');
    expect(draft!.status).toBe('pending');
    expect(cs.getContentStudioRun(run.id)?.draft_id).toBe(draftId);
  });

  it('to-draft: 404 fail-closed con la corrida de otro tenant', async () => {
    setFeatureOverride('content_studio', true);
    const runRes = await ownerReq('POST', '/admin/api/content-studio/run', { skillId: 'ideas' });
    const { run } = await runRes.json() as any;
    const res = await tenantReq('POST', `/admin/api/content-studio/${run.id}/to-draft`);
    expect(res.status).toBe(404);
  });
});
