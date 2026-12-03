/**
 * audiencia.ts - Wizard de activación de las funciones de audiencia.
 *
 * Asistente opt-in que prende o apaga de a una las 7 funciones del grupo
 * 'engagement' de modules.ts (social_inbox, social_listening,
 * competitor_benchmark, employee_advocacy, influencer_crm, inbound_notify,
 * lead_notify) usando el mismo mecanismo de feature_overrides que Módulos
 * (setFeatureOverride). Cada función tiene su descripción simple
 * (single-source desde MODULES_BY_FEATURE), un link a su guía en docs/guides/
 * y un link a la pantalla real donde se usa. inbound_notify y lead_notify
 * son default-OFF (modules.ts DEFAULT_OFF_FEATURES): vienen apagados y este
 * asistente es una de las formas de prenderlos.
 *
 * Los pasos embeben un tutorial corto renderizado con renderTutorialPanel
 * (credential-tutorials.ts), el mismo componente que usan
 * credentialTutorialPanel()/serviceTutorialPanel().
 *
 * The coordinator wires applyAudienciaSave into applyWizardSave.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { renderTutorialPanel, type CredentialTutorial } from './credential-tutorials';
import { MODULES_BY_FEATURE } from '../modules';
import { setFeatureOverride } from '../db';

/**
 * @summary Las 7 funciones de audiencia gestionadas por este wizard: feature,
 * guía de ayuda y la pantalla real donde se administra (rutas verificadas en
 * src/index.ts). inbound_notify y lead_notify no tienen pantalla propia:
 * son avisos automáticos sobre la bandeja y los leads.
 */
export const AUDIENCIA_MODULES: ReadonlyArray<{ feature: string; guide: string; page: string }> = [
  { feature: 'social_inbox', guide: 'UNIFIED_INBOX.md', page: '/admin/social/inbox' },
  { feature: 'social_listening', guide: 'SOCIAL_LISTENING.md', page: '/admin/listening' },
  { feature: 'competitor_benchmark', guide: 'COMPETITOR_BENCHMARK.md', page: '/admin/competitors' },
  { feature: 'employee_advocacy', guide: 'EMPLOYEE_ADVOCACY.md', page: '/admin/advocacy' },
  { feature: 'influencer_crm', guide: 'INFLUENCER_CRM.md', page: '/admin/influencers' },
  { feature: 'inbound_notify', guide: 'UNIFIED_INBOX.md', page: '/admin/social/inbox' },
  { feature: 'lead_notify', guide: 'UNIFIED_INBOX.md', page: '/admin/social/inbox' },
];

/**
 * @summary Feature names in applyWizardSave order (single source for the save
 * case in index.ts).
 */
export const AUDIENCIA_FEATURES: readonly string[] = AUDIENCIA_MODULES.map((m) => m.feature);

/**
 * Campos declarados fuera del render porque el handler POST corre
 * parseStepFields solo cuando el paso tiene `fields` (así el checkbox
 * desmarcado llega como `false`, no como ausencia). Los nombres de campo son
 * los feature names: el save los persiste directo con setFeatureOverride, sin
 * mapping extra.
 */
const ESCUCHAR_FIELDS: WizardField[] = AUDIENCIA_MODULES.filter(({ feature }) =>
  ['social_listening', 'competitor_benchmark'].includes(feature)
).map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} Se administra en <a href="${page}">${page}</a>. <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

const RESPONDER_FIELDS: WizardField[] = AUDIENCIA_MODULES.filter(({ feature }) =>
  ['social_inbox', 'inbound_notify', 'lead_notify'].includes(feature)
).map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  const extra = feature === 'inbound_notify' || feature === 'lead_notify'
    ? ' Viene apagado: al prenderlo, los avisos salen por el chat integrado del sitio (SgChat) si está conectado y si no por email a los responsables del área.'
    : '';
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''}${extra} Se administra en <a href="${page}">${page}</a>. <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

const AMPLIFICAR_FIELDS: WizardField[] = AUDIENCIA_MODULES.filter(({ feature }) =>
  ['employee_advocacy', 'influencer_crm'].includes(feature)
).map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  const extra = mod?.premium ? ' Función premium: necesita que tu licencia la incluya.' : '';
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''}${extra} Se administra en <a href="${page}">${page}</a>. <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

/**
 * @summary Local tutorial for the "escuchar" step, rendered through the
 * shared renderTutorialPanel component.
 */
const ESCUCHAR_TUTORIAL: CredentialTutorial = {
  id: 'audiencia-escuchar',
  platform: 'Escucha social y competencia',
  panelTitle: 'Cómo usar estas funciones',
  summary: 'La escucha social monitorea menciones de tu marca y el análisis de competencia compara tus redes contra las de tus competidores.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/SOCIAL_LISTENING.md',
  steps: [
    {
      title: 'PASO 1 — Activá las funciones que vas a usar',
      detail: 'Marcá en la lista de abajo solo lo que necesitás ahora. Al finalizar quedan prendidas exactamente esas, y podés volver a este asistente para apagarlas.',
    },
    {
      title: 'PASO 2 — Configurá las búsquedas de escucha',
      detail: 'Entrá a <strong><a href="/admin/listening">/admin/listening</a></strong> y creá las consultas de escucha: palabras clave de tu marca, productos o temas. El panel las monitorea y va acumulando menciones.',
    },
    {
      title: 'PASO 3 — Cargá a tus competidores',
      detail: 'En <strong><a href="/admin/competitors">/admin/competitors</a></strong> agregá las cuentas que querés comparar y pedí el análisis: vas a ver sus publicaciones y métricas lado a lado con las tuyas.',
    },
  ],
  pitfalls: [
    'La escucha social encuentra lo que las plataformas exponen públicamente: perfiles privados quedan fuera por diseño.',
    'Agregar un competidor no le avisa ni toca su cuenta: todo es lectura pública de datos.',
    'Si una consulta de escucha no trae nada, probá términos más amplios o sinónimos antes de darla de baja.',
  ],
};

const RESPONDER_TUTORIAL: CredentialTutorial = {
  id: 'audiencia-responder',
  platform: 'Bandeja unificada y avisos',
  panelTitle: 'Cómo usar estas funciones',
  summary: 'La bandeja junta todos los comentarios y mensajes de tus redes en un solo lugar; los avisos entrantes y de leads te avisan al instante cuando entra algo nuevo.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/UNIFIED_INBOX.md',
  steps: [
    {
      title: 'PASO 1 — Activá la bandeja y los avisos',
      detail: 'La <strong>bandeja de mensajes</strong> suele venir activa; los <strong>avisos de mensajes entrantes</strong> y de <strong>leads</strong> vienen apagados: marcálos abajo si querés enterarte al instante.',
    },
    {
      title: 'PASO 2 — Revisá la bandeja',
      detail: 'Entrá a <strong><a href="/admin/social/inbox">/admin/social/inbox</a></strong>: ves comentarios y mensajes de todas las redes juntos, con estado (pendiente/respondido) y respuestas sugeridas por IA.',
    },
    {
      title: 'PASO 3 — Configurá a dónde llegan los avisos',
      detail: 'Con los avisos activos, cada mensaje o lead nuevo se anuncia primero por el chat integrado de tu sitio (SgChat) si está conectado; si no, por email a los responsables del área. Los responsables se cargan en la configuración de leads.',
    },
  ],
  pitfalls: [
    'Los avisos no reemplazan la bandeja: siguen llegando todos los mensajes ahí, el aviso solo te avisa.',
    'Sin responsables del área cargados, el aviso cae en la dirección general de notificaciones: revisá esa configuración si nadie recibe nada.',
    'Responder desde la bandeja publica la respuesta en la red correspondiente: revisá antes de confirmar.',
  ],
};

const AMPLIFICAR_TUTORIAL: CredentialTutorial = {
  id: 'audiencia-amplificar',
  platform: 'Advocacy e influencers',
  panelTitle: 'Cómo usar estas funciones',
  summary: 'El advocacy de empleados facilita que tu equipo comparta el contenido de la empresa en sus perfiles, y la gestión de influencers organiza colaboraciones con creadores.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/EMPLOYEE_ADVOCACY.md',
  steps: [
    {
      title: 'PASO 1 — Verificá que tu licencia las incluya',
      detail: 'Estas dos funciones son <strong>premium</strong>: si tu plan no las incluye, el toggle quedará apagado aunque lo actives. Revisalo en Licencia y estado si no te funciona.',
    },
    {
      title: 'PASO 2 — Lanzá el advocacy con tu equipo',
      detail: 'Entrá a <strong><a href="/admin/advocacy">/admin/advocacy</a></strong> y creá la primera propuesta de contenido para que tus empleados la compartan desde sus cuentas, con seguimiento de quién compartió.',
    },
    {
      title: 'PASO 3 — Organizá a los influencers',
      detail: 'En <strong><a href="/admin/influencers">/admin/influencers</a></strong> cargá a los creadores con los que trabajás, sus datos de contacto y las colaboraciones vigentes con fechas y condiciones.',
    },
  ],
  pitfalls: [
    'El advocacy es voluntario por persona: cada empleado decide compartir desde su propia cuenta, nada se publica automático en perfiles personales.',
    'Los datos de contacto de influencers quedan en el panel: tratálos como datos personales a la hora de configurar retención en Privacidad y datos.',
    'Sin estas funciones en la licencia, las pantallas muestran el aviso de función desactivada: no es un error de instalación.',
  ],
};

/** @summary Boolean check tolerant to wizard_progress string round-trips. */
function isOn(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * applyAudienciaSave - Persiste los toggles de audiencia en feature_overrides.
 *
 * Cada feature presente como boolean en el body se guarda con
 * setFeatureOverride (mismo mecanismo que Módulos); ausencia = el paso no
 * participó de esta corrida: no tocar. Devuelve la lista de features que se
 * guardaron, en el orden del contrato AUDIENCIA_FEATURES.
 *
 * @param body - Submitted wizard data (ya normalizada por parseStepFields).
 * @returns Features que quedaron persistidas en esta corrida.
 */
export function applyAudienciaSave(body: Record<string, unknown>): string[] {
  const saved: string[] = [];
  for (const feature of AUDIENCIA_FEATURES) {
    if (typeof body[feature] === 'boolean') {
      setFeatureOverride(feature, body[feature] as boolean, undefined);
      saved.push(feature);
    }
  }
  return saved;
}

/**
 * audienciaWizard - Activación guiada de las funciones de audiencia.
 *
 * Cuatro pasos: escuchar (2 toggles), responder (3 toggles), amplificar
 * (2 toggles) y cierre honesto con el estado que queda. Todo es opt-in:
 * finalizar sin marcar nada deja el panel exactamente como estaba.
 */
export const audienciaWizard: Wizard = {
  id: 'audiencia',
  title: 'Audiencia e interacción',
  description: 'Activá de a una las funciones opt-in de audiencia: bandeja unificada, escucha social, análisis de competencia, advocacy de empleados, gestión de influencers y avisos de mensajes y leads entrantes. Cada una con su guía paso a paso.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
  doneUrl: '/admin/social/inbox',
  steps: [
    {
      id: 'escuchar',
      title: 'Escuchar',
      intro: 'Monitoreá menciones de tu marca y compará tus redes con las de tus competidores.',
      fields: ESCUCHAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(ESCUCHAR_TUTORIAL)}
        ${renderWizardFields(ESCUCHAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'responder',
      title: 'Responder',
      intro: 'Unifica todos los mensajes de tus redes en una sola bandeja y enterate al instante con los avisos.',
      fields: RESPONDER_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(RESPONDER_TUTORIAL)}
        ${infoBox('tip', 'Los avisos vienen apagados', 'Los avisos de mensajes entrantes y de leads son opt-in: vienen apagados por defecto y se prenden acá o desde Módulos. La bandeja en sí funciona igual sin avisos.')}
        ${renderWizardFields(RESPONDER_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'amplificar',
      title: 'Amplificar',
      intro: 'Que tu equipo comparta el contenido de la empresa y organizá las colaboraciones con creadores.',
      fields: AMPLIFICAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(AMPLIFICAR_TUTORIAL)}
        ${renderWizardFields(AMPLIFICAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedaron las funciones de audiencia.',
      render: (ctx: WizardStepContext) => {
        const allFields = [...ESCUCHAR_FIELDS, ...RESPONDER_FIELDS, ...AMPLIFICAR_FIELDS];
        const touched = allFields.some((f) => ctx.data[f.name] !== undefined);
        if (!touched) {
          return infoBox('warning', 'Sin cambios', 'No participaron los pasos de funciones: al finalizar no se toca nada y todo queda como estaba. Podés repetir este asistente cuando quieras.');
        }
        const on = allFields.filter((f) => isOn(ctx.data[f.name]));
        const off = allFields.filter((f) => !isOn(ctx.data[f.name]));
        const row = (f: WizardField) => {
          const mod = MODULES_BY_FEATURE.get(f.name);
          return `<li><strong>${f.label}</strong>${mod ? ` — ${mod.description}` : ''}</li>`;
        };
        return `
          ${on.length ? infoBox('success', 'Funciones activadas', `<ul>${on.map(row).join('')}</ul>`) : ''}
          ${off.length ? infoBox('info', 'Quedaron apagadas', `<ul>${off.map(row).join('')}</ul>`) : ''}
          <p>Después podés prender o apagar cada función de a una desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
        `;
      },
    },
  ],
};
