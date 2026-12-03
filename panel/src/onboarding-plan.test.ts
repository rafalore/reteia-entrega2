/*
 * onboarding-plan.test.ts - Tests del First-Run plan (CW-130, PARITY).
 *
 * Cubre el builder puro `firstRunPlan()` de src/wizards/onboarding.ts, que
 * arma el shape compartido con SgChat `{essential[], activated[], cursor,
 * essential_done, guided_done}` a partir del estado persistido honesto:
 *
 *   1. Shape exacto: solo las 5 claves del contrato, essential fijo.
 *   2. Estado vacío (sin corrida ni progreso): todo OFF, cursor en 'datos'.
 *   3. activated: respeta los marcadores extra en todas sus formas
 *      (boolean true, 1, '1', 'true'); cualquier otro valor queda OFF.
 *   4. cursor: mapea el índice persistido al step id y clampa extremos.
 *   5. essential_done: solo cuando la corrida existe Y los 3 pasos de
 *      provisioning tienen status 'done' persistido (nunca lo afirma sin eso).
 *   6. guided_done: refleja el flag completed persistido.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect } from 'bun:test';
import {
  firstRunPlan,
  FIRST_RUN_ESSENTIAL_STEPS,
  ONBOARDING_EXTRAS,
  onboardingWizard,
  type FirstRunPlan,
} from './wizards/onboarding';
import type { OnboardingRun, OnboardingStepState } from './onboarding';

function stepState(status: OnboardingStepState['status']): OnboardingStepState {
  return { status, attempts: status === 'pending' ? 0 : 1, error: null, ref: null, method: null, detail: {}, updated_at: '' };
}

function runWith(statuses: Record<'reteia' | 'odoo' | 'sgchat', OnboardingStepState['status']>): OnboardingRun {
  return {
    id: 'run-1',
    tenant_slug: 'acme-sa',
    customer_name: 'Acme S.A.',
    plan: 'starter',
    admin_email: 'admin@acme.com',
    steps: { reteia: stepState(statuses.reteia), odoo: stepState(statuses.odoo), sgchat: stepState(statuses.sgchat) },
    status: 'in_progress',
    created_at: '',
    updated_at: '',
  };
}

describe('firstRunPlan (CW-130 PARITY shape)', () => {
  it('returns exactly the 5 contract keys with the fixed essential path', () => {
    const plan = firstRunPlan({ data: {}, run: null, stepIndex: 0, completed: false });
    expect(Object.keys(plan).sort()).toEqual(['activated', 'cursor', 'essential', 'essential_done', 'guided_done']);
    expect(plan.essential).toEqual([...FIRST_RUN_ESSENTIAL_STEPS]);
    expect(plan.essential).toEqual(['datos', 'reteia', 'odoo', 'sgchat']);
  });

  it('empty state: nothing activated, cursor at datos, nothing done', () => {
    const plan: FirstRunPlan = firstRunPlan({ data: {}, run: null, stepIndex: 0, completed: false });
    expect(plan.activated).toEqual([]);
    expect(plan.cursor).toBe('datos');
    expect(plan.essential_done).toBe(false);
    expect(plan.guided_done).toBe(false);
  });

  it('activated picks up every extra marker form and ignores the rest', () => {
    const plan = firstRunPlan({
      data: { extra_redes: true, extra_ads: '1', extra_email: 1, extra_crm: 'true' },
      run: null,
      stepIndex: 0,
      completed: false,
    });
    expect(plan.activated).toEqual(ONBOARDING_EXTRAS.map((e) => e.id));
  });

  it('OFF markers (false, "0", 0, absent) never appear in activated', () => {
    const plan = firstRunPlan({
      data: { extra_redes: false, extra_ads: '0', extra_email: 0 },
      run: null,
      stepIndex: 0,
      completed: false,
    });
    expect(plan.activated).toEqual([]);
  });

  it('cursor maps the persisted step index to the step id', () => {
    const ids = onboardingWizard.steps.map((s) => s.id);
    expect(firstRunPlan({ data: {}, run: null, stepIndex: 2, completed: false }).cursor).toBe(ids[2]);
    expect(firstRunPlan({ data: {}, run: null, stepIndex: 6, completed: false }).cursor).toBe('resumen');
  });

  it('cursor clamps out-of-range indexes', () => {
    expect(firstRunPlan({ data: {}, run: null, stepIndex: 99, completed: false }).cursor).toBe('resumen');
    expect(firstRunPlan({ data: {}, run: null, stepIndex: -3, completed: false }).cursor).toBe('datos');
  });

  it('essential_done only when the run exists and all provisioning steps are done', () => {
    const allDone = runWith({ reteia: 'done', odoo: 'done', sgchat: 'done' });
    expect(firstRunPlan({ data: {}, run: allDone, stepIndex: 3, completed: false }).essential_done).toBe(true);
    const oneFailed = runWith({ reteia: 'done', odoo: 'failed', sgchat: 'done' });
    expect(firstRunPlan({ data: {}, run: oneFailed, stepIndex: 3, completed: false }).essential_done).toBe(false);
    const oneManual = runWith({ reteia: 'done', odoo: 'done', sgchat: 'manual' });
    expect(firstRunPlan({ data: {}, run: oneManual, stepIndex: 3, completed: false }).essential_done).toBe(false);
    expect(firstRunPlan({ data: {}, run: null, stepIndex: 3, completed: false }).essential_done).toBe(false);
  });

  it('guided_done reflects the persisted completed flag', () => {
    expect(firstRunPlan({ data: {}, run: null, stepIndex: 5, completed: true }).guided_done).toBe(true);
    expect(firstRunPlan({ data: {}, run: null, stepIndex: 5, completed: false }).guided_done).toBe(false);
  });

  it('essential is a fresh copy per call (callers cannot mutate the constant)', () => {
    const a = firstRunPlan({ data: {}, run: null, stepIndex: 0, completed: false });
    a.essential.push('tampered');
    const b = firstRunPlan({ data: {}, run: null, stepIndex: 0, completed: false });
    expect(b.essential).toEqual(['datos', 'reteia', 'odoo', 'sgchat']);
  });
});
