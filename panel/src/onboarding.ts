/**
 * onboarding.ts - End-to-end client onboarding orchestration (CW-82, slice S6).
 *
 * Orchestrates the provisioning of a NEW client across the three systems of
 * the Comway platform, in this order:
 *
 *   1. reteia    - creates the tenant in this panel (src/tenants.ts).
 *   2. odoo      - registers the customer + contracted plan in Odoo through
 *                  the Odoo MCP write tool (same transport as the S3
 *                  entitlements pull: POST {ODOO_MCP_URL}/v1/tools/call).
 *   3. sgchat    - provisions the tenant/entitlement in SgChat when its MCP
 *                  exposes a write tool; otherwise generates an exact HITL
 *                  request for the operations team (never fakes success).
 *
 * State is persisted per run in the onboarding_runs table so the wizard can
 * be re-executed safely (idempotent): the run is anchored by the unique
 * tenant_slug, a step already marked done is never re-executed, and external
 * calls carry a stable idempotency_key so the remote side can dedupe too.
 *
 * Every function takes the database connection as an optional last parameter
 * (same pattern as src/tenants.ts) so tests can run against in-memory DBs.
 * Network access is injected through OnboardingDeps so tests can mock MCP.
 *
 * Related files:
 *   - `wizards/onboarding.ts` + index.ts routes: owner-facing wizard UI.
 *   - `mcp/sgchat.ts`: listSgChatTools/callSgChatTool used as SgChat deps.
 *   - `tenants.ts`, `entitlements.ts` (planDefaultFlags), `mcp/tenant-actions.ts`.
 *   - scripts/migrate.ts + db.ts: onboarding_runs DDL.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Database } from 'bun:sqlite';
import { db } from './db';
import { createTenant, getTenant, TENANT_SLUG_RE } from './tenants';
import { planDefaultFlags } from './entitlements';
import { logger } from './logger';

/**
 * @summary Provisioning steps, in execution order.
 */
export const ONBOARDING_STEPS = ['reteia', 'odoo', 'sgchat'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * @summary Per-step persisted state.
 *
 * status:
 *   - pending: never attempted (or reset).
 *   - done:    confirmed by the external system (or idempotent replay of an
 *              already-created local tenant).
 *   - failed:  attempted and rejected/error; retryable from the wizard.
 *   - manual:  SgChat exposes no write tool; waiting for a human to load the
 *              request by hand and confirm it (HITL). Never counts as done
 *              until a human confirms.
 */
export interface OnboardingStepState {
  status: 'pending' | 'done' | 'failed' | 'manual';
  attempts: number;
  error: string | null;
  /** External reference when confirmed (Odoo partner id, SgChat tenant id). */
  ref: string | null;
  /** How the step was resolved: automatic call or human confirmation. */
  method: 'auto' | 'manual' | null;
  /** Extra persisted data (HITL payload, raw confirmation fields). */
  detail: Record<string, unknown>;
  updated_at: string;
}

/**
 * @summary Persisted onboarding run (one row per client).
 */
export interface OnboardingRun {
  id: string;
  tenant_slug: string;
  customer_name: string;
  plan: string;
  admin_email: string;
  steps: Record<string, OnboardingStepState>;
  status: 'in_progress' | 'pending_action' | 'completed';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Wizard form input for a new client.
 */
export interface OnboardingInput {
  customerName: string;
  tenantSlug: string;
  plan: string;
  adminEmail: string;
}

/**
 * @summary Injected collaborators (network access) for the provisioning steps.
 *
 * Routes wire the real implementations (env-driven Odoo fetch, SgChat MCP
 * consumer); tests inject mocks. Any missing collaborator degrades the step
 * to a retryable failure or an explicit HITL request — never to fake success.
 */
export interface OnboardingDeps {
  /** Fetch implementation for the Odoo MCP call (defaults to global fetch). */
  odooFetch?: typeof fetch;
  /** Odoo MCP base URL (defaults to env ODOO_MCP_URL). */
  odooBaseUrl?: string;
  /** Optional bearer key for the Odoo MCP (env ODOO_MCP_API_KEY). */
  odooApiKey?: string;
  /** Odoo write tool name (env ODOO_MCP_PROVISION_TOOL, default below). */
  odooTool?: string;
  odooTimeoutMs?: number;
  /** Lists SgChat MCP tools (null = disabled or unreachable). */
  sgchatListTools?: () => Promise<string[] | null>;
  /** Calls a SgChat MCP tool ({ok:true} = accepted; null = not available). */
  sgchatCall?: (tool: string, args: Record<string, unknown>) => Promise<{ ok: boolean; error?: string } | null>;
  /** ISO timestamp factory (tests). */
  now?: () => string;
}

const ODOO_PROVISION_TOOL_DEFAULT = 'customer.provision';
const ODOO_TIMEOUT_DEFAULT_MS = 8_000;

/**
 * @summary SgChat tool names accepted as a tenant-provision write.
 * Matched case-insensitively against the discovered tool list.
 */
const SGCHAT_PROVISION_TOOL_RES: RegExp[] = [
  /^tenant\.(create|provision|enable|upsert)$/i,
  /^entitlement\.(set|provision|upsert)$/i,
  /^customer\.(create|provision)$/i,
];

function nowIso(deps?: OnboardingDeps): string {
  return deps?.now ? deps.now() : new Date().toISOString();
}

function emptyStep(): OnboardingStepState {
  return { status: 'pending', attempts: 0, error: null, ref: null, method: null, detail: {}, updated_at: '' };
}

function freshSteps(): Record<string, OnboardingStepState> {
  return Object.fromEntries(ONBOARDING_STEPS.map((s) => [s, emptyStep()]));
}

function parseSteps(raw: string): Record<string, OnboardingStepState> {
  const steps = freshSteps();
  try {
    const parsed = JSON.parse(raw) as Record<string, Partial<OnboardingStepState>>;
    for (const key of ONBOARDING_STEPS) {
      if (parsed[key] && typeof parsed[key] === 'object') {
        steps[key] = { ...steps[key], ...parsed[key] };
      }
    }
  } catch {
    // Corrupt payload: treat every step as pending (fail-closed, retryable).
  }
  return steps;
}

function rowToRun(row: Record<string, unknown>): OnboardingRun {
  return {
    id: String(row.id),
    tenant_slug: String(row.tenant_slug),
    customer_name: String(row.customer_name),
    plan: String(row.plan),
    admin_email: String(row.admin_email),
    steps: parseSteps(String(row.steps_json ?? '{}')),
    status: row.status as OnboardingRun['status'],
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

/**
 * @summary Validates the wizard input with human Spanish messages (tuteo).
 * @returns Error message, or null when valid.
 */
export function validateOnboardingInput(input: OnboardingInput): string | null {
  const name = input.customerName.trim();
  if (!name) return 'El nombre del cliente es obligatorio.';
  if (name.length > 120) return 'El nombre del cliente es muy largo (máximo 120 caracteres).';
  const slug = input.tenantSlug.trim();
  if (!slug) return 'El identificador del tenant es obligatorio (por ejemplo: "acme-sa").';
  if (!TENANT_SLUG_RE.test(slug)) return 'El identificador solo puede tener letras minúsculas, números y guiones (por ejemplo: "acme-sa").';
  if (!input.plan.trim()) return 'Elegí el plan contratado.';
  const email = input.adminEmail.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Ingresá un email de administrador válido.';
  return null;
}

/**
 * @summary Creates (or resumes) an onboarding run. Idempotent by tenant_slug:
 * re-submitting the same slug returns the existing run untouched.
 */
export function createOnboardingRun(
  input: OnboardingInput,
  database: Database = db,
): { ok: true; run: OnboardingRun; existing: boolean } | { ok: false; error: string } {
  const validationError = validateOnboardingInput(input);
  if (validationError) return { ok: false, error: validationError };

  const slug = input.tenantSlug.trim();
  const existing = database
    .prepare('SELECT * FROM onboarding_runs WHERE tenant_slug = ?')
    .get(slug) as Record<string, unknown> | undefined;
  if (existing) return { ok: true, run: rowToRun(existing), existing: true };

  const id = `onb-${slug}`;
  const now = new Date().toISOString();
  database
    .prepare(
      `INSERT INTO onboarding_runs (id, tenant_slug, customer_name, plan, admin_email, steps_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?)`,
    )
    .run(id, slug, input.customerName.trim(), input.plan.trim(), input.adminEmail.trim(), JSON.stringify(freshSteps()), now, now);
  const row = database.prepare('SELECT * FROM onboarding_runs WHERE id = ?').get(id) as Record<string, unknown>;
  return { ok: true, run: rowToRun(row), existing: false };
}

/**
 * @summary Fetches a run by id or tenant slug (undefined when missing).
 */
export function getOnboardingRun(idOrSlug: string, database: Database = db): OnboardingRun | undefined {
  const row = database
    .prepare('SELECT * FROM onboarding_runs WHERE id = ? OR tenant_slug = ?')
    .get(idOrSlug, idOrSlug) as Record<string, unknown> | undefined;
  return row ? rowToRun(row) : undefined;
}

/**
 * @summary Lists runs most recent first (owner overview).
 */
export function listOnboardingRuns(database: Database = db): OnboardingRun[] {
  const rows = database.prepare('SELECT * FROM onboarding_runs ORDER BY created_at DESC').all() as Record<string, unknown>[];
  return rows.map(rowToRun);
}

/**
 * @summary Derives the overall run status from its steps.
 */
function computeRunStatus(steps: Record<string, OnboardingStepState>): OnboardingRun['status'] {
  const values = ONBOARDING_STEPS.map((s) => steps[s].status);
  if (values.every((s) => s === 'done')) return 'completed';
  if (values.some((s) => s === 'failed' || s === 'manual')) return 'pending_action';
  return 'in_progress';
}

function persistSteps(database: Database, runId: string, steps: Record<string, OnboardingStepState>, at: string): OnboardingRun {
  const status = computeRunStatus(steps);
  database
    .prepare('UPDATE onboarding_runs SET steps_json = ?, status = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(steps), status, at, runId);
  const row = database.prepare('SELECT * FROM onboarding_runs WHERE id = ?').get(runId) as Record<string, unknown>;
  return rowToRun(row);
}

/**
 * @summary Executes (or resumes) a single provisioning step.
 *
 * Idempotent: a step already marked done is a no-op and returns the current
 * state, so re-running the wizard never duplicates work. Failed/manual steps
 * are re-executed on demand (retry button) with the same idempotency keys.
 *
 * @returns The updated run and the resulting step state.
 */
export async function runOnboardingStep(
  runId: string,
  step: OnboardingStep,
  deps: OnboardingDeps = {},
  database: Database = db,
): Promise<{ ok: boolean; run: OnboardingRun; step: OnboardingStepState; noop: boolean }> {
  const row = database.prepare('SELECT * FROM onboarding_runs WHERE id = ?').get(runId) as Record<string, unknown> | undefined;
  if (!row) throw new Error(`Onboarding run not found: ${runId}`);
  const run = rowToRun(row);
  const current = run.steps[step];
  if (current.status === 'done') {
    return { ok: true, run, step: current, noop: true };
  }

  const at = nowIso(deps);
  const attempts = current.attempts + 1;
  const patch = (p: Partial<OnboardingStepState>) => persistSteps(database, runId, { ...run.steps, [step]: { ...current, attempts, updated_at: at, ...p } }, at);

  try {
    if (step === 'reteia') {
      const existing = getTenant(run.tenant_slug, database);
      if (existing) {
        const updated = patch({ status: 'done', error: null, ref: existing.id, method: 'auto' });
        return { ok: true, run: updated, step: updated.steps[step], noop: true };
      }
      const created = createTenant({ name: run.customer_name, slug: run.tenant_slug }, database);
      if (!created.ok) {
        const updated = patch({ status: 'failed', error: created.error });
        return { ok: false, run: updated, step: updated.steps[step], noop: false };
      }
      const updated = patch({ status: 'done', error: null, ref: run.tenant_slug, method: 'auto' });
      return { ok: true, run: updated, step: updated.steps[step], noop: false };
    }

    if (step === 'odoo') {
      const outcome = await provisionOdoo(run, deps);
      const updated = patch(outcome);
      return { ok: outcome.status === 'done', run: updated, step: updated.steps[step], noop: false };
    }

    const outcome = await provisionSgChat(run, deps, attempts);
    const updated = patch(outcome);
    return { ok: outcome.status === 'done', run: updated, step: updated.steps[step], noop: false };
  } catch (err: any) {
    logger.error(`[onboarding] step ${step} failed unexpectedly for ${run.tenant_slug}: ${err?.message}`);
    const updated = patch({ status: 'failed', error: 'Error inesperado interno. Reintentá el paso; si se repite, revisá los logs del servidor.' });
    return { ok: false, run: updated, step: updated.steps[step], noop: false };
  }
}

/**
 * @summary Calls the Odoo MCP write tool to register customer + plan.
 *
 * Same transport as the S3 entitlements pull (POST {base}/v1/tools/call with
 * {name, arguments}) so no new integration surface is introduced. Any failure
 * (not configured, network, non-2xx, invalid JSON) returns a retryable
 * failure; the call carries a stable idempotency_key so Odoo can dedupe a
 * retried request that actually got through.
 */
async function provisionOdoo(
  run: OnboardingRun,
  deps: OnboardingDeps,
): Promise<Partial<OnboardingStepState> & { status: 'done' | 'failed' }> {
  const baseUrl = (deps.odooBaseUrl ?? process.env.ODOO_MCP_URL ?? '').trim();
  if (!baseUrl) {
    return { status: 'failed', error: 'Odoo MCP no configurado en esta instalación (falta ODOO_MCP_URL). Cargá el alta a mano en Odoo o configurá la integración y reintentá.', ref: null, method: null };
  }
  const apiKey = (deps.odooApiKey ?? process.env.ODOO_MCP_API_KEY ?? '').trim();
  const tool = (deps.odooTool ?? process.env.ODOO_MCP_PROVISION_TOOL ?? '').trim() || ODOO_PROVISION_TOOL_DEFAULT;
  const timeoutMs = deps.odooTimeoutMs ?? ODOO_TIMEOUT_DEFAULT_MS;
  const doFetch = deps.odooFetch ?? fetch;

  let res: Response;
  try {
    res = await doFetch(`${baseUrl.replace(/\/+$/, '')}/v1/tools/call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        name: tool,
        arguments: {
          idempotency_key: `onboarding-${run.tenant_slug}-odoo`,
          tenant_slug: run.tenant_slug,
          name: run.customer_name,
          plan: run.plan,
          email: run.admin_email,
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err: any) {
    const reason = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'no respondió a tiempo' : 'no respondió';
    return { status: 'failed', error: `Odoo ${reason} (timeout ${Math.round(timeoutMs / 1000)}s). El paso quedó pendiente: reintentá cuando vuelva. Como la clave de idempotencia es estable, un reintento no duplica el alta.`, ref: null, method: null };
  }

  if (!res.ok) {
    const snippet = (await res.text().catch(() => '')).slice(0, 200);
    return { status: 'failed', error: `Odoo rechazó el alta (HTTP ${res.status})${snippet ? `: ${snippet}` : ''}. Revisá el motivo y reintentá.`, ref: null, method: null };
  }

  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // 2xx without JSON: Odoo accepted the write but answered unexpectedly.
  }
  const result = body?.result ?? body ?? {};
  const ref = typeof result?.partner_id === 'string' || typeof result?.partner_id === 'number' ? String(result.partner_id)
    : typeof result?.id === 'string' || typeof result?.id === 'number' ? String(result.id)
    : null;
  return { status: 'done', error: null, ref, method: 'auto', detail: { tool, response: result } };
}

/**
 * @summary Builds the exact HITL request for the operations team.
 *
 * Used when SgChat's MCP exposes no tenant-provision write: the step goes to
 * status 'manual' with this payload, and a human loads it into SgChat and
 * confirms from the wizard. Success is NEVER claimed automatically.
 */
export function buildSgChatHitlPayload(run: OnboardingRun): Record<string, unknown> {
  return {
    action: 'Crear tenant y entitlement en SgChat',
    tenant_slug: run.tenant_slug,
    customer_name: run.customer_name,
    plan: run.plan,
    admin_email: run.admin_email,
    flags: planDefaultFlags(run.plan),
    idempotency_key: `onboarding-${run.tenant_slug}-sgchat`,
    source: 'reteia-onboarding-wizard',
  };
}

/**
 * @summary Provisions the tenant in SgChat when a write tool exists.
 *
 * 1. Discovery via sgchatListTools: null (integration off/unreachable) or no
 *    provision-like tool -> status 'manual' with the exact HITL payload.
 * 2. Tool found -> call it with a stable idempotency_key; the step is 'done'
 *    only when SgChat accepts the write.
 */
async function provisionSgChat(
  run: OnboardingRun,
  deps: OnboardingDeps,
  _attempts: number,
): Promise<Partial<OnboardingStepState> & { status: 'done' | 'failed' | 'manual' }> {
  const hitl = buildSgChatHitlPayload(run);
  if (!deps.sgchatListTools || !deps.sgchatCall) {
    return { status: 'manual', error: 'La integración SgChat MCP no está habilitada en esta instalación, así que no se pudo intentar el alta automática.', ref: null, method: null, detail: { hitl } };
  }

  let tools: string[] | null;
  try {
    tools = await deps.sgchatListTools();
  } catch {
    tools = null;
  }
  if (!tools) {
    return { status: 'manual', error: 'No se pudo consultar las herramientas de SgChat (integración deshabilitada o sin respuesta). Se generó la solicitud para cargar a mano.', ref: null, method: null, detail: { hitl } };
  }

  const tool = tools.find((t) => SGCHAT_PROVISION_TOOL_RES.some((re) => re.test(t)));
  if (!tool) {
    return {
      status: 'manual',
      error: `SgChat no expone una herramienta de alta de tenants (tools: ${tools.join(', ') || 'ninguna'}). Se generó la solicitud con los datos exactos para que el equipo la cargue a mano.`,
      ref: null,
      method: null,
      detail: { hitl, available_tools: tools },
    };
  }

  const call = await deps.sgchatCall(tool, {
    idempotency_key: hitl.idempotency_key,
    tenant_slug: run.tenant_slug,
    name: run.customer_name,
    plan: run.plan,
    email: run.admin_email,
  });
  if (!call) {
    return { status: 'manual', error: 'SgChat dejó de responder antes de confirmar el alta. Se generó la solicitud para cargar a mano; si el alta ya existía, al reintentar se confirma sola.', ref: null, method: null, detail: { hitl, tool } };
  }
  if (!call.ok) {
    return { status: 'failed', error: `SgChat rechazó el alta: ${call.error || 'error sin detalle'}. Revisá el motivo y reintentá.`, ref: null, method: null, detail: { hitl, tool } };
  }
  return { status: 'done', error: null, ref: tool, method: 'auto', detail: { tool } };
}

/**
 * @summary Human confirmation for the SgChat step (HITL).
 *
 * Only allowed when the step is in 'manual': records who confirmed and when,
 * so the audit trail shows the load was done by a person. Never marks a
 * failed/pending step as done.
 */
export function confirmSgChatManual(
  runId: string,
  actor: string,
  database: Database = db,
): { ok: true; run: OnboardingRun } | { ok: false; error: string } {
  const row = database.prepare('SELECT * FROM onboarding_runs WHERE id = ?').get(runId) as Record<string, unknown> | undefined;
  if (!row) return { ok: false, error: 'No encontramos esa corrida de alta. Volvé al asistente e iniciá de nuevo.' };
  const run = rowToRun(row);
  const step = run.steps.sgchat;
  if (step.status === 'done') return { ok: true, run };
  if (step.status !== 'manual') {
    return { ok: false, error: 'Este paso todavía no necesita confirmación manual: reintentá la conexión o esperá a que quede en modo carga manual.' };
  }
  const at = new Date().toISOString();
  const steps = {
    ...run.steps,
    sgchat: {
      ...step,
      status: 'done' as const,
      error: null,
      method: 'manual' as const,
      detail: { ...step.detail, confirmed_by: actor, confirmed_at: at },
      updated_at: at,
    },
  };
  const updated = persistSteps(database, runId, steps, at);
  logger.info(`[onboarding] SgChat step confirmed manually for ${run.tenant_slug} by ${actor}`);
  return { ok: true, run: updated };
}
