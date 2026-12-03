/**
 * onboarding.ts - Client onboarding wizard definition (CW-82, slice S6; CW-129
 * First Run polish).
 *
 * Owner-facing guided flow that provisions a NEW client end to end:
 *
 *   1. datos   - customer name, tenant slug, plan, admin email. With just
 *                these 4 fields the system already works out of the box.
 *   2. reteia  - creates the tenant in this panel (status + deep link).
 *   3. odoo    - registers customer + plan in Odoo via MCP (retryable; a
 *                failure never aborts the flow).
 *   4. sgchat  - provisions the tenant in SgChat when its MCP exposes a
 *                write tool; otherwise shows the exact HITL request for the
 *                operations team with a manual-confirm button.
 *   5. extras  - CW-129: opt-in toggles for social / ads / email / CRM. All
 *                OFF by default; each toggle links to its own wizard.
 *   6. inteligencia-artificial - opt-in markers for the 8 IA SOTA modules.
 *                Same contract as extras: checking the box is only a marker;
 *                activation happens in the 'ia-sota' wizard (linked).
 *   7. resumen - honest per-step states, "your system is already running"
 *                box, per-extra on/off list with direct wizard buttons.
 *
 * Served by dedicated routes (/admin/onboarding) in index.ts because each
 * provisioning step runs real external calls with async confirmation, which
 * the generic wizard save path cannot do. The routes inject the persisted
 * run into ctx.data._run (plus _deep links); this file only renders.
 *
 * Related files:
 *   - `src/onboarding.ts`: run state machine + provisioning executors.
 *   - `index.ts`: GET/POST /admin/onboarding + retry + sgchat-confirm routes.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { codeBlock, infoBox, renderWizardFields } from '../wizard-framework';
import { escapeHtml } from '../views';
import { serviceTutorialPanel } from './service-tutorials';
import { MODULES_BY_FEATURE } from '../modules';
import { ONBOARDING_STEPS, type OnboardingRun, type OnboardingStepState } from '../onboarding';

/**
 * @summary Plans offered in the wizard (business defaults of entitlements.ts).
 */
export const ONBOARDING_PLANS = [
  { value: 'starter', label: 'Starter — para arrancar' },
  { value: 'pro', label: 'Pro — para crecer' },
];

/**
 * @summary Fields of step 1 (datos). Extracted so the declarative `fields`
 * stay available for parseStepFields (checkbox/typed normalization on POST)
 * while the custom `render` adds the first-run tip and the embedded tutorial
 * (CW-129).
 */
const DATOS_FIELDS: WizardField[] = [
  {
    name: 'customer_name',
    label: 'Nombre del cliente',
    type: 'text',
    required: true,
    placeholder: 'Acme S.A.',
    help: 'Es el nombre comercial que ve el cliente en su panel y en los registros de Odoo.',
  },
  {
    name: 'tenant_slug',
    label: 'Identificador del tenant (slug)',
    type: 'text',
    required: true,
    placeholder: 'acme-sa',
    help: 'Su identificador único en Reteia, Odoo y SgChat: solo letras minúsculas, números y guiones. Si el alta ya existe, el asistente continúa donde quedó.',
  },
  {
    name: 'plan',
    label: 'Plan contratado',
    type: 'select',
    required: true,
    options: ONBOARDING_PLANS,
    // CW-129: sane default — the minimum viable system is Starter.
    value: 'starter',
    help: 'Starter alcanza para arrancar y se puede cambiar después. El plan define qué funciones tiene habilitadas el cliente.',
  },
  {
    name: 'admin_email',
    label: 'Email del administrador',
    type: 'email',
    required: true,
    placeholder: 'admin@acme.com',
    help: 'Acá llegan las invitaciones y los avisos importantes del sistema: tiene que ser una casilla real que revisen.',
  },
];

/**
 * @summary CW-129: opt-in extras (step 5). All OFF by default; each toggle
 * links to the wizard that actually configures the extra, because checking
 * the box here is only a marker — nothing external is touched until that
 * wizard is completed.
 */
const EXTRA_FIELDS: WizardField[] = [
  {
    name: 'extra_redes',
    label: 'Redes sociales',
    type: 'checkbox',
    placeholder: 'Activar redes sociales',
    help: 'Publicá en Facebook, Instagram, LinkedIn y más desde el panel. Cada red se conecta en su propio asistente: <a href="/admin/wizard/facebook">abrir asistente de redes →</a>',
  },
  {
    name: 'extra_ads',
    label: 'Publicidad (Ads)',
    type: 'checkbox',
    placeholder: 'Activar publicidad',
    help: 'Campañas de Meta/Google con presupuesto controlado desde el panel: <a href="/admin/onboarding/ads">abrir asistente de ads →</a>',
  },
  {
    name: 'extra_email',
    label: 'Email',
    type: 'checkbox',
    placeholder: 'Activar email',
    help: 'Envíos transaccionales (bienvenidas, recuperos) con tu proveedor SMTP: <a href="/admin/wizard/email-channel">abrir asistente de email →</a>',
  },
  {
    name: 'extra_crm',
    label: 'CRM',
    type: 'checkbox',
    placeholder: 'Activar CRM',
    help: 'Sincronizá contactos y cotizaciones con tu CRM (HubSpot, Salesforce, Odoo u otro): <a href="/admin/wizard/crm-connectors">abrir asistente de CRM →</a>',
  },
];

/**
 * @summary Módulos IA SOTA del paso "inteligencia-artificial". Mismo contrato
 * que los extras (CW-129): el checkbox es solo un marcador guardado en
 * wizard_progress; la activación real (feature_overrides) ocurre en el
 * asistente 'ia-sota', linkeado en el paso y en el resumen. Las labels y
 * descripciones salen de MODULES_BY_FEATURE (single source, grupo 'ia').
 * `requiresAgentic` marca los que solo corren con el modo agentes autónomos
 * (runtime agéntico gated por agentic_runtime).
 */
export const IA_SOTA_EXTRAS = [
  { id: 'rag_hybrid', field: 'extra_ia_rag_hybrid', guide: 'RAG.md', requiresAgentic: false },
  { id: 'graphrag', field: 'extra_ia_graphrag', guide: 'RAG.md', requiresAgentic: false },
  { id: 'evals', field: 'extra_ia_evals', guide: 'EVALUACIONES.md', requiresAgentic: false },
  { id: 'observabilidad', field: 'extra_ia_observabilidad', guide: 'OBSERVABILIDAD.md', requiresAgentic: false },
  { id: 'tool_intent_guard', field: 'extra_ia_tool_intent_guard', guide: 'PERMISOS_INTENCION.md', requiresAgentic: false },
  { id: 'reflexion', field: 'extra_ia_reflexion', guide: 'REFLEXION.md', requiresAgentic: true },
  { id: 'tot_planner', field: 'extra_ia_tot_planner', guide: 'TOT_PLANNER.md', requiresAgentic: true },
  { id: 'lora_adapters', field: 'extra_ia_lora_adapters', guide: 'LORA_ADAPTERS.md', requiresAgentic: false },
  { id: 'slm_precompress', field: 'extra_ia_slm_precompress', guide: 'SLM_PRECOMPRESION.md', requiresAgentic: false },
] as const;

/** @summary Declarative checkbox fields for the IA step (parseStepFields contract). */
const IA_SOTA_FIELDS: WizardField[] = IA_SOTA_EXTRAS.map((m) => {
  const mod = MODULES_BY_FEATURE.get(m.id);
  const dep = m.requiresAgentic
    ? ' Solo funciona con el <strong>modo agentes autónomos</strong> activo (se prende desde Módulos).'
    : '';
  return {
    name: m.field,
    label: mod?.label ?? m.id,
    type: 'checkbox',
    placeholder: `Anotar ${mod?.label ?? m.id}`,
    help: `${mod?.description ?? ''}${dep} Guía: <a href="/admin/docs/guides/${m.guide}" target="_blank" rel="noopener">/admin/docs/guides/${m.guide}</a>.`,
  };
});

/**
 * @summary CW-130 (PARITY): the panel's complementary (opt-in) sections.
 * Single source for the extras step fields, the summary CTAs, the
 * Activation Hub and the First-Run plan endpoint — every section is OFF by
 * default and its only action is a "Configurar" deep-link to its own
 * wizard. `id` is the stable cross-system identifier (form field is the
 * panel-local `extra_<id>`).
 */
export const ONBOARDING_EXTRAS = [
  { id: 'redes', field: 'extra_redes', label: 'Redes sociales', href: '/admin/wizard/facebook', cta: 'Configurar redes' },
  { id: 'ads', field: 'extra_ads', label: 'Publicidad (Ads)', href: '/admin/onboarding/ads', cta: 'Configurar ads' },
  { id: 'email', field: 'extra_email', label: 'Email', href: '/admin/wizard/email-channel', cta: 'Configurar email' },
  { id: 'crm', field: 'extra_crm', label: 'CRM', href: '/admin/wizard/crm-connectors', cta: 'Conectar CRM' },
] as const;

/** @summary Label + wizard link for each extra (summary screen, CW-129). */
const EXTRAS_META: Record<string, { label: string; href: string; cta: string }> = Object.fromEntries(
  ONBOARDING_EXTRAS.map((e) => [e.field, { label: e.label, href: e.href, cta: e.cta }]),
);

/** @summary A submitted extra counts as ON for boolean true or common string forms. */
export function extraEnabled(data: Record<string, any>, name: string): boolean {
  const v = data[name];
  return v === true || v === 1 || v === '1' || v === 'true';
}

/**
 * @summary Run + deep links injected into wizard data by the routes.
 */
interface WizardRunData {
  run: OnboardingRun | null;
  deep: { odooWebUrl: string; sgchatBaseUrl: string };
}

function runData(ctx: WizardStepContext): WizardRunData {
  return {
    run: (ctx.data._run as OnboardingRun | null) ?? null,
    deep: (ctx.data._deep as WizardRunData['deep']) ?? { odooWebUrl: '', sgchatBaseUrl: '' },
  };
}

/**
 * @summary CW-178 (W1): el wizard de onboarding también está registrado en
 * allWizards (para tener su tarjeta en el hub de asistentes), pero sus altas
 * reales solo se ejecutan en sus rutas dedicadas /admin/onboarding, que le
 * inyectan el run persistido en `ctx.data._run`. La ruta genérica
 * /admin/wizard/:id no inyecta `_run`: en ese caso los pasos muestran este
 * aviso honesto (nada se ejecuta ni se confirma desde acá) en vez de simular
 * el flujo.
 */
function servedByGenericRoute(ctx: WizardStepContext): boolean {
  return !('_run' in ctx.data);
}

function genericRouteNotice(ctx: WizardStepContext): string {
  if (!servedByGenericRoute(ctx)) return '';
  return infoBox('warning', 'Abrilo desde su página propia', 'Este asistente da de alta clientes en los sistemas reales (Reteia, Odoo y SgChat) y solo se ejecuta desde <a href="/admin/onboarding">/admin/onboarding</a>. Desde esta vista los pasos son de solo lectura: nada se provisiona ni se confirma acá.');
}

/**
 * @summary Renders an honest per-step status chip. Never claims success
 * without a persisted 'done' state.
 */
function stepChip(st: OnboardingStepState | undefined): string {
  if (!st || st.status === 'pending') {
    return '<span class="onb-chip onb-chip-pending">⏳ Sin ejecutar todavía</span>';
  }
  if (st.status === 'done') {
    const label = st.method === 'manual' ? '✅ Cargado a mano (confirmado)' : '✅ Confirmado';
    const ref = st.ref ? ` · ref: <code>${escapeHtml(st.ref)}</code>` : '';
    return `<span class="onb-chip onb-chip-done">${label}${ref}</span>`;
  }
  if (st.status === 'manual') {
    return '<span class="onb-chip onb-chip-manual">⏳ Pendiente: carga manual en SgChat</span>';
  }
  return '<span class="onb-chip onb-chip-failed">❌ Falló — se puede reintentar</span>';
}

function stepError(st: OnboardingStepState | undefined): string {
  if (!st || !st.error) return '';
  return infoBox('warning', 'Qué pasó', escapeHtml(st.error));
}

function stepMeta(st: OnboardingStepState | undefined): string {
  if (!st || (!st.attempts && st.status === 'pending')) return '';
  const when = st.updated_at ? ` · última ejecución: ${escapeHtml(st.updated_at.replace('T', ' ').slice(0, 19))}` : '';
  return `<p class="field-help">Intentos: ${st.attempts}${when}</p>`;
}

/**
 * @summary Retry button for a step (posts to the dedicated retry route).
 */
function retryButton(step: string, label = 'Reintentar este paso'): string {
  return `
    <input type="hidden" name="retry_step" value="${escapeHtml(step)}">
    <button type="submit" formaction="/admin/onboarding/retry" class="wizard-next">${escapeHtml(label)}</button>
  `;
}

/**
 * @summary Body of a provisioning step (reteia / odoo / sgchat).
 */
function provisioningStepBody(
  ctx: WizardStepContext,
  step: 'reteia' | 'odoo' | 'sgchat',
  intro: string,
  extra: (st: OnboardingStepState | undefined, deep: WizardRunData['deep'], run: OnboardingRun) => string,
): string {
  const { run, deep } = runData(ctx);
  const st = run?.steps[step];
  const hitl = st?.detail?.hitl as Record<string, unknown> | undefined;
  const hitlBox = step === 'sgchat' && st?.status === 'manual' && hitl
    ? `${infoBox('info', 'Solicitud pendiente para el equipo (HITL)', 'SgChat no confirma el alta automática todavía. Copiá estos datos exactos en SgChat y, cuando termines, confirmá abajo.')}
       ${codeBlock(JSON.stringify(hitl, null, 2), 'json')}`
    : '';
  return `
    ${genericRouteNotice(ctx)}
    <p class="wizard-intro">${intro}</p>
    ${run ? '' : infoBox('info', 'Todavía no iniciaste el alta', 'Completá el paso 1 (datos del cliente) y este paso se ejecuta automáticamente.')}
    ${run ? stepChip(st) : ''}
    ${stepError(st)}
    ${stepMeta(st)}
    ${hitlBox}
    ${run && st && st.status !== 'done' ? retryButton(step, step === 'sgchat' && st.status === 'manual' ? 'Reintentar conexión con SgChat' : 'Reintentar este paso') : ''}
    ${run ? extra(st, deep, run) : ''}
  `;
}

/**
 * @summary onboardingWizard - Alta de cliente nuevo de punta a punta.
 */
export const onboardingWizard: Wizard = {
  id: 'onboarding',
  title: 'Alta de cliente nuevo',
  description: 'Dá de alta un cliente en todo el sistema de una vez: tenant en Reteia, registro en Odoo y provisión en SgChat. Con los datos básicos ya queda funcionando; redes, ads, email y CRM son opt-in. Re-ejecutable sin duplicar nada.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/></svg>',
  steps: [
    {
      id: 'datos',
      title: 'Datos del cliente',
      intro: 'Estos datos se usan para crear el tenant en Reteia y el registro en Odoo y SgChat. El identificador (slug) es único: si el alta ya existe, el asistente continúa donde quedó.',
      fields: DATOS_FIELDS,
      // CW-129: first-run framing (minimum viable system) + embedded usage
      // guide; the fields themselves render through the shared helper so the
      // declarative contract (required, defaults) stays single-source.
      render: (ctx: WizardStepContext) => `
        <p class="wizard-intro">Un paso a la vez: estos 4 datos son todo lo que necesitás acá. Después el asistente trabaja solo y te muestra el estado real de cada sistema.</p>
        ${infoBox('tip', 'Con estos 4 datos alcanza', 'Cuando termines, el sistema ya queda <strong>funcionando</strong> con valores por defecto sanos. Todo lo demás (redes, ads, email, CRM) es opt-in: se activa después, solo si lo necesitás.')}
        ${serviceTutorialPanel('onboarding')}
        ${renderWizardFields(DATOS_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'reteia',
      title: 'Tenant en Reteia',
      render: (ctx: WizardStepContext) => provisioningStepBody(
        ctx,
        'reteia',
        'Creamos el tenant en este panel. Es el paso base: sin tenant no hay panel para el cliente.',
        (st, _deep, run) => st?.status === 'done'
          ? infoBox('success', 'Listo', `El tenant <code>${escapeHtml(run.tenant_slug)}</code> ya existe en Reteia. Desde <a href="/admin/tenants">Empresas</a> podés asignarle usuarios.`)
          : '',
      ),
    },
    {
      id: 'odoo',
      title: 'Alta en Odoo',
      render: (ctx: WizardStepContext) => serviceTutorialPanel('odoo-mcp') + provisioningStepBody(
        ctx,
        'odoo',
        'Registramos el cliente y el plan contratado en Odoo (sistema comercial) por MCP. Si Odoo no responde, el paso queda pendiente: podés seguir y reintentar después.',
        (st, deep, _run) => {
          const link = deep.odooWebUrl
            ? `<p><a href="${escapeHtml(deep.odooWebUrl)}" target="_blank" rel="noopener noreferrer" class="official-link">🔗 Abrir Odoo</a></p>`
            : '';
          const tip = st?.status === 'done'
            ? infoBox('success', 'Listo', 'Odoo confirmó el alta del cliente con el plan contratado.')
            : infoBox('tip', 'No aborta el alta', 'Si Odoo está caído, el resto del flujo sigue. Este paso se puede reintentar las veces que haga falta sin duplicar el registro (usa clave de idempotencia estable).');
          return `${link}${tip}`;
        },
      ),
    },
    {
      id: 'sgchat',
      title: 'Alta en SgChat',
      render: (ctx: WizardStepContext) => provisioningStepBody(
        ctx,
        'sgchat',
        'Provisionamos el tenant en SgChat (chat omnicanal). Si SgChat no ofrece alta automática, generamos la solicitud exacta para que el equipo la cargue a mano y la confirme acá.',
        (st, deep, _run) => {
          const link = deep.sgchatBaseUrl
            ? `<p><a href="${escapeHtml(deep.sgchatBaseUrl)}" target="_blank" rel="noopener noreferrer" class="official-link">🔗 Abrir SgChat</a></p>`
            : '';
          const confirm = st?.status === 'manual'
            ? `
              <input type="hidden" name="confirm_run" value="${escapeHtml(runData(ctx).run?.id || '')}">
              <button type="submit" formaction="/admin/onboarding/sgchat-confirm" class="wizard-finish">Ya lo cargué en SgChat — confirmar</button>
              <p class="field-help">Solo pulsalo cuando el equipo haya cargado el tenant en SgChat con los datos de arriba. Se registra quién confirmó y cuándo.</p>
            `
            : '';
          const tip = st?.status === 'done'
            ? infoBox('success', 'Listo', st.method === 'manual' ? 'El equipo confirmó la carga manual en SgChat.' : 'SgChat confirmó el alta automática del tenant.')
            : '';
          return `${link}${tip}${confirm}`;
        },
      ),
    },
    {
      id: 'extras',
      title: 'Extras (opcionales)',
      skippable: true,
      fields: EXTRA_FIELDS,
      // CW-129: everything stays OFF unless explicitly enabled here. Checking
      // a box is only a marker: the actual connection happens in each extra's
      // own wizard (linked in the help text and in the summary screen).
      render: (ctx: WizardStepContext) => `
        <p class="wizard-intro">Todo lo de esta página queda <strong>apagado</strong> salvo que lo actives. Son canales y conectores extra: el sistema ya funciona completo sin ellos.</p>
        ${infoBox('info', 'Cero presión', 'Podés activar cada extra ahora o dentro de un mes, desde acá o desde su propio asistente. Nada se publica ni se conecta hasta que lo configures, y nada de esto afecta lo que ya quedó funcionando.')}
        ${renderWizardFields(EXTRA_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'inteligencia-artificial',
      title: 'Inteligencia artificial (opcional)',
      skippable: true,
      fields: IA_SOTA_FIELDS,
      // Mismo contrato que extras (CW-129): marcar es solo un recordatorio;
      // la activación real se confirma en el asistente 'ia-sota', linkeado.
      render: (ctx: WizardStepContext) => `
        <p class="wizard-intro">Las funciones avanzadas de IA vienen <strong>apagadas</strong> por defecto y no hacen falta para que el sistema funcione. Anotá acá las que te interesen y el resumen te deja el acceso directo para activarlas de punta a punta.</p>
        ${infoBox('info', 'Marcar no activa nada todavía', 'Al activar una función, el asistente de <a href="/admin/wizard/ia-sota">funciones avanzadas de IA</a> te muestra la guía de cada una y prende solo lo que elijas. Podés saltear este paso y volver cuando quieras.')}
        ${infoBox('tip', 'Dos funciones piden el modo agentes autónomos', 'La planificación con alternativas y el aprendizaje del revisor solo corren con el <strong>modo agentes autónomos</strong> activo (se prende desde Módulos). El resto funciona sin ese requisito.')}
        ${renderWizardFields(IA_SOTA_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'resumen',
      title: 'Resumen del alta',
      render: (ctx: WizardStepContext) => {
        const { run, deep } = runData(ctx);
        if (!run) {
          return `${genericRouteNotice(ctx)}${infoBox('info', 'Todavía no hay nada que resumir', 'Volvé al paso 1 y completá los datos del cliente.')}`;
        }
        const pending = (['reteia', 'odoo', 'sgchat'] as const).filter((s) => run.steps[s].status !== 'done');
        const labels = { reteia: 'Tenant en Reteia', odoo: 'Alta en Odoo', sgchat: 'Alta en SgChat' };
        const sgManual = run.steps.sgchat.status === 'manual' ? (run.steps.sgchat.detail?.hitl as Record<string, unknown> | undefined) : undefined;
        const rows = (['reteia', 'odoo', 'sgchat'] as const).map((s) => {
          const chip = s === 'sgchat' && sgManual
            ? `${stepChip(run.steps[s])}<p class="field-help">SgChat no confirmó el alta automática. La solicitud exacta quedó guardada en el paso 4 para que el equipo la cargue a mano y la confirme.</p>`
            : stepChip(run.steps[s]);
          return `<tr><td>${labels[s]}</td><td>${chip}</td><td>${escapeHtml(run.steps[s].error || '')}</td></tr>`;
        }).join('');
        const links = [
          '<a href="/admin/tenants">Panel Reteia — Empresas</a>',
          deep.odooWebUrl ? `<a href="${escapeHtml(deep.odooWebUrl)}" target="_blank" rel="noopener noreferrer">Odoo</a>` : '',
          deep.sgchatBaseUrl ? `<a href="${escapeHtml(deep.sgchatBaseUrl)}" target="_blank" rel="noopener noreferrer">SgChat</a>` : '',
        ].filter(Boolean).map((l) => `<li>${l}</li>`).join('');
        // CW-129: minimum-viable-system confirmation + exact extras state.
        const reteiaDone = run.steps.reteia.status === 'done';
        const enabledExtras = EXTRA_FIELDS.filter((f) => extraEnabled(ctx.data, f.name));
        const disabledExtras = EXTRA_FIELDS.filter((f) => !extraEnabled(ctx.data, f.name));
        const extrasHtml = `
          <h3>Extras</h3>
          <p class="field-help">Canales opt-in: lo que activaste quedó anotado y el resto queda disponible para cuando quieras, sin tocar lo que ya funciona.</p>
          <ul class="onb-extras-list">
            ${enabledExtras.map((f) => {
              const m = EXTRAS_META[f.name];
              return `<li><span class="onb-chip onb-chip-done">✅ Activo</span> <strong>${m.label}</strong> <a class="onb-extra-cta" href="${m.href}">${m.cta} →</a></li>`;
            }).join('')}
            ${disabledExtras.map((f) => {
              const m = EXTRAS_META[f.name];
              return `<li><span class="onb-chip onb-chip-pending">⏸️ Apagado</span> <strong>${m.label}</strong> — podés activarlo después desde <a href="${m.href}">su asistente</a>.</li>`;
            }).join('')}
          </ul>`;
        // IA SOTA: solo se lista si el paso participó de esta corrida; si se
        // saltó (o el alta es vieja), una sola línea al asistente alcanza.
        const iaTouched = IA_SOTA_FIELDS.some((f) => ctx.data[f.name] !== undefined);
        const iaHtml = iaTouched
          ? `
          <h3>Inteligencia artificial</h3>
          <p class="field-help">Funciones IA opt-in: lo que anotaste quedó guardado; la activación se confirma en <a href="/admin/wizard/ia-sota">su asistente</a>, con la guía de cada función.</p>
          <ul class="onb-extras-list">
            ${IA_SOTA_FIELDS.filter((f) => extraEnabled(ctx.data, f.name)).map((f) => `<li><span class="onb-chip onb-chip-done">✅ Anotado</span> <strong>${escapeHtml(f.label)}</strong> <a class="onb-extra-cta" href="/admin/wizard/ia-sota">Configurar →</a></li>`).join('')}
            ${IA_SOTA_FIELDS.filter((f) => !extraEnabled(ctx.data, f.name)).map((f) => `<li><span class="onb-chip onb-chip-pending">⏸️ Apagado</span> <strong>${escapeHtml(f.label)}</strong> — podés activarlo después desde <a href="/admin/wizard/ia-sota">su asistente</a>.</li>`).join('')}
          </ul>`
          : `
          <h3>Inteligencia artificial</h3>
          <p class="field-help">Sin funciones anotadas (opcional). Cuando quieras, activalas desde el <a href="/admin/wizard/ia-sota">asistente de funciones avanzadas de IA</a>.</p>`;
        // CW-202: el alta deja el sistema funcionando, pero la configuración
        // inicial del tenant (checklist de setup) quedaba desconectada del
        // flujo. El resumen cierra el lazo: enlaza cada ítem con su asistente
        // o pantalla, mismo mapa que computeSetupChecklist (setup-checklist.ts).
        const setupItems = [
          { label: 'Datos de la empresa', href: '/admin/wizard/general', cta: 'Asistente de configuración general' },
          { label: 'Logo y colores de marca', href: '/admin/wizard/brand', cta: 'Asistente de marca' },
          { label: 'Proveedor de IA conectado', href: '/admin/wizard/llm', cta: 'Asistente de IA' },
          { label: 'Al menos una red social conectada', href: '/admin/wizard/facebook', cta: 'Asistentes de redes' },
          { label: 'Envío de emails configurado', href: '/admin/wizard/email-channel', cta: 'Asistente de email' },
          { label: 'Conocimiento de marca cargado', href: '/admin/wizard/prompts', cta: 'Asistente de prompts' },
          { label: 'Sitio web conectado', href: '/admin/wizard/wordpress', cta: 'Asistente de sitio' },
        ];
        const setupHtml = `
          <h3>Configuración inicial</h3>
          <p class="field-help">El sistema ya opera con valores sanos; estos pasos lo dejan con la marca, la IA y los canales del cliente. Cada uno tiene asistente propio y el progreso se ve en <a href="/admin/wizards">Asistentes de configuración</a>.</p>
          <ul class="onb-extras-list">
            ${setupItems.map((i) => `<li><strong>${i.label}</strong> <a class="onb-extra-cta" href="${i.href}">${i.cta} →</a></li>`).join('')}
          </ul>`;
        return `
          <p class="wizard-intro">Estado real de cada sistema. Nada se marca como listo sin confirmación del sistema correspondiente.</p>
          ${reteiaDone
            ? infoBox('success', 'Tu sistema ya está funcionando', `El panel de <code>${escapeHtml(run.tenant_slug)}</code> ya existe y opera con valores por defecto sanos. No hace falta configurar nada más para empezar a usarlo.`)
            : ''}
          <table class="onb-summary">
            <thead><tr><th>Paso</th><th>Estado</th><th>Detalle</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          ${pending.length
            ? infoBox('warning', 'Falta confirmar', `Pasos pendientes: ${pending.join(', ')}. Podés reintentarlos desde sus pasos; el alta no se duplica al reintentar.`)
            : infoBox('success', 'Alta completa', 'Los tres sistemas confirmaron el alta del cliente.')}
          ${setupHtml}
          ${extrasHtml}
          ${iaHtml}
          <h3>Accesos directos</h3>
          <ul>${links}</ul>
        `;
      },
    },
  ],
};

/**
 * @summary CW-130 (PARITY): First-Run plan shape shared with SgChat —
 * `{essential[], activated[], cursor, essential_done, guided_done}`. Exposed
 * read-only by GET /admin/onboarding/plan; additive, never breaks the
 * existing wizard routes.
 */
export interface FirstRunPlan {
  /** Step ids of the minimum viable system (everything else is opt-in). */
  essential: string[];
  /** Ids of the complementary sections explicitly activated (subset of ONBOARDING_EXTRAS ids). */
  activated: string[];
  /** Step id where the guided wizard currently stands ('datos' when never started). */
  cursor: string;
  /** All provisioning steps confirmed by the real systems (never claimed without persisted 'done'). */
  essential_done: boolean;
  /** The guided wizard was finished (persisted completed flag). */
  guided_done: boolean;
}

/** @summary Step ids of the essential path (1 data + 3 provisioning steps). */
export const FIRST_RUN_ESSENTIAL_STEPS = ['datos', 'reteia', 'odoo', 'sgchat'] as const;

/**
 * @summary Build the First-Run plan from honest persisted state: wizard
 * progress data (extra markers), the onboarding run (provisioning step
 * states), the persisted step index (cursor) and the completed flag.
 */
export function firstRunPlan(opts: {
  data: Record<string, unknown>;
  run: OnboardingRun | null;
  stepIndex: number;
  completed: boolean;
}): FirstRunPlan {
  const { data, run, stepIndex, completed } = opts;
  const clamped = Math.min(Math.max(stepIndex, 0), onboardingWizard.steps.length - 1);
  return {
    essential: [...FIRST_RUN_ESSENTIAL_STEPS],
    activated: ONBOARDING_EXTRAS.filter((e) => extraEnabled(data, e.field)).map((e) => e.id),
    cursor: onboardingWizard.steps[clamped]?.id ?? 'datos',
    essential_done: Boolean(run && ONBOARDING_STEPS.every((s) => run.steps[s].status === 'done')),
    guided_done: completed,
  };
}

/**
 * @summary Wizard-scoped CSS (chips + summary table + extras list). Injected
 * by the routes next to wizardCss() so onboarding pages stay self-contained.
 */
export function onboardingCss(): string {
  return `
    .onb-chip { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 0.85rem; font-weight: 600; margin: 4px 0; }
    .onb-chip-done { background: rgba(34, 197, 94, 0.15); color: var(--success, #22c55e); }
    .onb-chip-pending { background: rgba(148, 163, 184, 0.15); color: var(--muted, #94a3b8); }
    .onb-chip-manual { background: rgba(245, 158, 11, 0.15); color: var(--warning, #f59e0b); }
    .onb-chip-failed { background: rgba(239, 68, 68, 0.15); color: var(--danger, #ef4444); }
    .onb-summary { width: 100%; border-collapse: collapse; margin: 12px 0; }
    .onb-summary th, .onb-summary td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border, #1e293b); vertical-align: top; }
    .onb-extras-list { list-style: none; padding-left: 0; margin: 8px 0 16px; }
    .onb-extras-list li { margin-bottom: 8px; }
    .onb-extra-cta { display: inline-block; margin-left: 8px; }
  `;
}
