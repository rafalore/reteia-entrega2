/**
 * evals.test.ts - Tests for AI evaluations (golden set + LLM judge, CW-198).
 *
 * Covers: stable mocked judge, strict pass^k (one failure sinks the case),
 * one persisted run per attempt (count per case = k), generation failure
 * degrading to a persisted FAIL run, tenant isolation (store + routes), the
 * DEFAULT_OFF feature flag showing a friendly notice, closed-channel
 * validation on case creation and the background run through the routes.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db, setFeatureOverride, deleteFeatureOverride } from './db';
import {
  listEvalsCases,
  getEvalsCase,
  insertEvalsCase,
  deleteEvalsCase,
  listEvalsRuns,
} from './evals-store';
import {
  EVAL_CHANNELS,
  isEvalChannel,
  normalizeJudgeVerdict,
  runGoldenSet,
  compareRuns,
  type EvalJudgeVerdict,
} from './evals';
import { createEvalsRoutes, getEvalsRunState, __resetEvalsRunStates, type EvalsRunState } from './evals-routes';

const TENANT_A = 'evals-test-tenant-a';
const TENANT_B = 'evals-test-tenant-b';

function cleanTenant(tenantId: string) {
  db.prepare('DELETE FROM evals_runs WHERE tenant_id = ?').run(tenantId);
  db.prepare('DELETE FROM evals_cases WHERE tenant_id = ?').run(tenantId);
}

function runCountForCase(caseId: number): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM evals_runs WHERE case_id = ?').get(caseId) as { n: number };
  return row.n;
}

const generateStub = async () => ({ text: 'Texto de prueba generado para el caso.', model: 'mock-model' });
const judgePass = async (): Promise<EvalJudgeVerdict> => ({ score: 0.9, verdict: 'PASS', reasons: ['cumple todo'] });

/** requireAuth stand-in: injects a fixed tenant user like index.ts does. */
function makeRequireAuth(tenantId: string) {
  return (handler: (c: any, user: any) => Promise<Response> | Response) => {
    return async (c: any) => {
      const user = { username: `evals-tester-${tenantId}`, role: 'admin', tenant_id: tenantId };
      c.set('user', user);
      c.set('tenantContext', { tenantId, partnerId: null, isOwner: false });
      return handler(c, user);
    };
  };
}

const appA = createEvalsRoutes(makeRequireAuth(TENANT_A) as any, { generate: generateStub, judge: judgePass });
const appB = createEvalsRoutes(makeRequireAuth(TENANT_B) as any, { generate: generateStub, judge: judgePass });

function formPost(app: ReturnType<typeof createEvalsRoutes>, path: string, fields: Record<string, string>) {
  const body = new URLSearchParams(fields);
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
}

async function waitForRun(scope: string, timeoutMs = 5000): Promise<EvalsRunState> {
  const start = Date.now();
  for (;;) {
    const state = getEvalsRunState(scope);
    if (state && state.status !== 'running') return state;
    if (Date.now() - start > timeoutMs) throw new Error(`timeout esperando la corrida de evals (${scope})`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('evals channels + judge normalization', () => {
  it('el set de canales es cerrado y reconocible', () => {
    expect(EVAL_CHANNELS.length).toBeGreaterThan(5);
    for (const ch of EVAL_CHANNELS) {
      expect(isEvalChannel(ch.id)).toBe(true);
    }
    expect(isEvalChannel('myspace')).toBe(false);
    expect(isEvalChannel('')).toBe(false);
  });

  it('normalizeJudgeVerdict acota el score a [0,1] y pliega el veredicto a PASS|FAIL', () => {
    expect(normalizeJudgeVerdict({ score: 1.5, verdict: 'PASS', reasons: ['ok', 42, 'bien'] }))
      .toEqual({ score: 1, verdict: 'PASS', reasons: ['ok', 'bien'] });
    expect(normalizeJudgeVerdict({ score: -3, verdict: 'excelente', reasons: 'no-array' }))
      .toEqual({ score: 0, verdict: 'FAIL', reasons: [] });
    expect(normalizeJudgeVerdict(null)).toEqual({ score: 0, verdict: 'FAIL', reasons: [] });
  });
});

describe('runGoldenSet', () => {
  beforeEach(() => {
    cleanTenant(TENANT_A);
    cleanTenant(TENANT_B);
  });

  afterEach(() => {
    cleanTenant(TENANT_A);
    cleanTenant(TENANT_B);
  });

  it('juez mockeado estable: persiste k corridas por caso y pass^k = true', async () => {
    const id1 = insertEvalsCase(db, TENANT_A, 'instagram', 'Post sobre fibra óptica', JSON.stringify(['menciona fibra']));
    const id2 = insertEvalsCase(db, TENANT_A, 'blog', 'Artículo sobre WiFi 7', null);
    const cases = listEvalsCases(db, TENANT_A).map((r) => ({ ...r, expectations: 'menciona fibra' }));

    const summary = await runGoldenSet({ db, tenantId: TENANT_A, cases, k: 3, generate: generateStub, judge: judgePass });

    expect(summary.totals.cases).toBe(2);
    expect(summary.totals.runs).toBe(6);
    expect(summary.totals.passedCases).toBe(2);
    for (const caseSummary of summary.cases) {
      expect(caseSummary.runs).toBe(3);
      expect(caseSummary.passCount).toBe(3);
      expect(caseSummary.passK).toBe(true);
      expect(caseSummary.avgScore).toBeCloseTo(0.9);
      // Resumen persiste runs: count por caso = k.
      expect(runCountForCase(caseSummary.caseId)).toBe(3);
    }
    const runs = listEvalsRuns(db, TENANT_A);
    expect(runs.length).toBe(6);
    for (const run of runs) {
      expect(run.verdict).toBe('PASS');
      expect(run.model).toBe('mock-model');
      expect(run.tenant_id).toBe(TENANT_A);
    }
    expect(id1).toBeGreaterThan(0);
    expect(id2).toBeGreaterThan(0);
  });

  it('pass^k estricto: una sola falla hunde el caso (la peor corrida manda)', async () => {
    insertEvalsCase(db, TENANT_A, 'x', 'Tuit de lanzamiento', null);
    insertEvalsCase(db, TENANT_A, 'x', 'Otro tuit', null);
    let call = 0;
    const flakyJudge = async (): Promise<EvalJudgeVerdict> => {
      call += 1;
      // Segunda llamada del batch falla: el caso 1 no puede pasar con k=3.
      return call === 2
        ? { score: 0.2, verdict: 'FAIL', reasons: ['no cumple'] }
        : { score: 0.9, verdict: 'PASS', reasons: ['cumple'] };
    };
    // La corrida falla para el caso que recibe la 2da llamada del juez;
    // localizamos cuál fue mirando el detalle en vez de asumir el orden.
    const cases = listEvalsCases(db, TENANT_A).map((r) => ({ ...r, expectations: '' }));
    const summary = await runGoldenSet({ db, tenantId: TENANT_A, cases, k: 3, generate: generateStub, judge: flakyJudge });

    const failedCase = summary.cases.find((c) => c.minScore === 0.2)!;
    const cleanCase = summary.cases.find((c) => c.minScore !== 0.2)!;
    expect(failedCase.passCount).toBe(2);
    expect(failedCase.passK).toBe(false);
    expect(cleanCase.passK).toBe(true);
    expect(summary.totals.passedCases).toBe(1);
  });

  it('falla de generación degrada a run FAIL persistido (count por caso siempre = k)', async () => {
    const id = insertEvalsCase(db, TENANT_A, 'linkedin', 'Post sobre soporte técnico', null);
    let attempts = 0;
    const flakyGenerate = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('ollama caído');
      return { text: 'salida ok', model: 'mock-model' };
    };
    const summary = await runGoldenSet({
      db,
      tenantId: TENANT_A,
      cases: [{ id, channel: 'linkedin', brief: 'Post sobre soporte técnico', expectations: '' }],
      k: 2,
      generate: flakyGenerate,
      judge: judgePass,
    });

    expect(summary.cases[0].passK).toBe(false);
    expect(summary.cases[0].passCount).toBe(1);
    expect(summary.cases[0].details[0].verdict).toBe('FAIL');
    expect(summary.cases[0].details[0].reasons[0]).toContain('la generación falló');
    expect(runCountForCase(id)).toBe(2);
  });

  it('aislamiento por tenant: el tenant B no ve ni borra casos del A', () => {
    const idA = insertEvalsCase(db, TENANT_A, 'instagram', 'Caso del tenant A', null);

    expect(listEvalsCases(db, TENANT_B)).toEqual([]);
    expect(getEvalsCase(db, TENANT_B, idA)).toBeUndefined();
    expect(getEvalsCase(db, TENANT_A, idA)?.brief).toBe('Caso del tenant A');
    expect(deleteEvalsCase(db, TENANT_B, idA)).toBe(false);
    expect(getEvalsCase(db, null, idA)).toBeDefined(); // el caso sigue existiendo
    expect(deleteEvalsCase(db, TENANT_A, idA)).toBe(true);
    expect(getEvalsCase(db, null, idA)).toBeUndefined();
  });

  it('compareRuns detecta regresión y cambios de pass^k', async () => {
    const id = insertEvalsCase(db, TENANT_A, 'blog', 'Artículo', null);
    const caseLike = [{ id, channel: 'blog', brief: 'Artículo', expectations: '' }];
    const judgeOk = async (): Promise<EvalJudgeVerdict> => ({ score: 0.9, verdict: 'PASS', reasons: [] });
    const judgeBad = async (): Promise<EvalJudgeVerdict> => ({ score: 0.3, verdict: 'FAIL', reasons: [] });

    const before = await runGoldenSet({ db, tenantId: TENANT_A, cases: caseLike, k: 1, generate: generateStub, judge: judgeOk });
    const after = await runGoldenSet({ db, tenantId: TENANT_A, cases: caseLike, k: 1, generate: generateStub, judge: judgeBad });
    const comparison = compareRuns(before, after);

    expect(comparison.scoreDelta).toBeCloseTo(0.3 - 0.9);
    expect(comparison.passKDelta).toBe(-1);
    expect(comparison.regressed.length).toBe(1);
    expect(comparison.regressed[0].caseId).toBe(id);
    expect(comparison.lostPassK).toEqual([id]);
    expect(comparison.gainedPassK).toEqual([]);
    expect(comparison.improved).toEqual([]);
  });
});

describe('evals routes + feature flag', () => {
  beforeEach(() => {
    cleanTenant(TENANT_A);
    cleanTenant(TENANT_B);
    deleteFeatureOverride('evals');
    __resetEvalsRunStates();
  });

  afterEach(() => {
    cleanTenant(TENANT_A);
    cleanTenant(TENANT_B);
    deleteFeatureOverride('evals');
    __resetEvalsRunStates();
  });

  it('flag OFF → GET muestra aviso amable con link a Módulos (200, sin datos)', async () => {
    insertEvalsCase(db, TENANT_A, 'instagram', 'Caso que NO debería listarse', null);
    const res = await appA.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('no activado');
    expect(html).toContain('/admin/modules');
    expect(html).not.toContain('Crear caso');
    expect(html).not.toContain('Ejecutar evaluación');
    expect(html).not.toContain('Caso que NO debería listarse');
  });

  it('flag ON → GET muestra estado, casos del tenant y formularios', async () => {
    setFeatureOverride('evals', true);
    insertEvalsCase(db, TENANT_A, 'instagram', 'Post de fibra para el feed', JSON.stringify(['menciona fibra']));
    const res = await appA.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Evaluaciones');
    expect(html).toContain('Ejecutar evaluación');
    expect(html).toContain('Crear caso de prueba');
    expect(html).toContain('Post de fibra para el feed');
    expect(html).toContain('Todos los canales');
  });

  it('crear caso valida canal cerrado (select): canal libre → error y sin fila', async () => {
    setFeatureOverride('evals', true);
    const res = await formPost(appA, '/case', { channel: 'canal-inventado', brief: 'Algo', expectations: '' });
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get('location')).toContain('error=1');
    expect(listEvalsCases(db, TENANT_A)).toEqual([]);
  });

  it('crear caso: brief vacío → error; caso válido → guardado con expectativas JSON', async () => {
    setFeatureOverride('evals', true);
    const empty = await formPost(appA, '/case', { channel: 'instagram', brief: '   ', expectations: '' });
    expect(empty.headers.get('location')).toContain('error=1');
    expect(listEvalsCases(db, TENANT_A)).toEqual([]);

    const ok = await formPost(appA, '/case', {
      channel: 'blog',
      brief: 'Artículo sobre telefonía IP',
      expectations: 'Menciona la telefonía IP\nTono técnico pero claro',
    });
    expect(ok.headers.get('location')).toContain('error=0');
    const cases = listEvalsCases(db, TENANT_A);
    expect(cases.length).toBe(1);
    expect(cases[0].channel).toBe('blog');
    expect(cases[0].tenant_id).toBe(TENANT_A);
    expect(JSON.parse(cases[0].expectations_json!)).toEqual(['Menciona la telefonía IP', 'Tono técnico pero claro']);
  });

  it('borrar caso: el propio tenant lo borra; el tenant B no puede borrarlo', async () => {
    setFeatureOverride('evals', true);
    const id = insertEvalsCase(db, TENANT_A, 'x', 'Caso a proteger', null);

    const foreign = await formPost(appB, `/case/${id}/delete`, {});
    expect(foreign.headers.get('location')).toContain('error=1');
    expect(getEvalsCase(db, TENANT_A, id)).toBeDefined();

    const own = await formPost(appA, `/case/${id}/delete`, {});
    expect(own.headers.get('location')).toContain('error=0');
    expect(getEvalsCase(db, TENANT_A, id)).toBeUndefined();
    expect(runCountForCase(id)).toBe(0);
  });

  it('tenant B no ve los casos del tenant A en la página', async () => {
    setFeatureOverride('evals', true);
    insertEvalsCase(db, TENANT_A, 'instagram', 'Secreto comercial del tenant A', null);
    const res = await appB.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('Secreto comercial del tenant A');
    expect(html).toContain('Todavía no hay casos');
  });

  it('POST /run ejecuta en segundo plano y persiste k corridas por caso', async () => {
    setFeatureOverride('evals', true);
    insertEvalsCase(db, TENANT_A, 'instagram', 'Caso uno', null);
    insertEvalsCase(db, TENANT_A, 'facebook', 'Caso dos', JSON.stringify(['incluye llamado a la acción']));

    const res = await formPost(appA, '/run', { k: '3', channel: 'all' });
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get('location')).toContain('error=0');
    expect(decodeURIComponent(res.headers.get('location')!)).toContain('en curso');

    const state = await waitForRun(TENANT_A);
    expect(state.status).toBe('done');
    expect(state.summary?.totals.runs).toBe(6);
    expect(state.summary?.totals.passedCases).toBe(2);

    const runs = listEvalsRuns(db, TENANT_A);
    expect(runs.length).toBe(6);
    for (const run of runs) {
      expect(run.verdict).toBe('PASS');
      expect(JSON.parse(run.judge_json!).reasons).toEqual(['cumple todo']);
    }

    // La página ya muestra el último resultado del caso.
    const page = await appA.request('/');
    const html = await page.text();
    expect(html).toContain('casos aprobaron');
    expect(html).toContain('PASS');
  });

  it('POST /run filtra por canal y rechaza k inválida con default 5', async () => {
    setFeatureOverride('evals', true);
    insertEvalsCase(db, TENANT_A, 'instagram', 'Caso instagram', null);
    insertEvalsCase(db, TENANT_A, 'blog', 'Caso blog', null);

    const res = await formPost(appA, '/run', { k: '7', channel: 'instagram' });
    expect(res.headers.get('location')).toContain('error=0');
    const state = await waitForRun(TENANT_A);
    expect(state.status).toBe('done');
    // k=7 inválida → default 5; solo el caso de instagram corre.
    expect(state.summary?.totals.cases).toBe(1);
    expect(state.summary?.k).toBe(5);
    expect(state.summary?.cases[0].channel).toBe('instagram');
  });

  it('POST /run sin casos → error amable', async () => {
    setFeatureOverride('evals', true);
    const res = await formPost(appA, '/run', { k: '1', channel: 'all' });
    expect(res.headers.get('location')).toContain('error=1');
    expect(getEvalsRunState(TENANT_A)).toBeUndefined();
  });
});
