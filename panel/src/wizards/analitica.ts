/**
 * analitica.ts - Wizard de activación de analítica, reportes y Looker Studio.
 *
 * Asistente opt-in que prende o apaga de a una las funciones del grupo
 * 'analitica' de modules.ts (reports, advanced_analytics, paid_reports) y la
 * integración 'looker_studio' del grupo 'integraciones', usando el mismo
 * mecanismo de feature_overrides que Módulos (setFeatureOverride). Cada
 * función tiene su descripción simple (single-source desde
 * MODULES_BY_FEATURE), un link a su guía en docs/guides/ y un link a la
 * pantalla real donde se usa. La pantalla /admin/analytics (objetivos,
 * alertas y exportación CSV/PDF) se habilita con advanced_analytics.
 *
 * Los pasos embeben un tutorial corto renderizado con renderTutorialPanel
 * (credential-tutorials.ts), el mismo componente que usan
 * credentialTutorialPanel()/serviceTutorialPanel().
 *
 * The coordinator wires applyAnaliticaSave into applyWizardSave.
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
 * @summary Las funciones de analítica gestionadas por este wizard: feature,
 * guía de ayuda y la pantalla real donde se usa (rutas verificadas en
 * src/index.ts, src/feature-routes.ts y src/looker-studio-routes.ts).
 */
export const ANALITICA_MODULES: ReadonlyArray<{ feature: string; guide: string; page: string }> = [
  { feature: 'advanced_analytics', guide: 'ANALYTICS.md', page: '/admin/analytics' },
  { feature: 'reports', guide: 'REPORTES_TESTS.md', page: '/admin/reports/tests' },
  { feature: 'paid_reports', guide: 'NARRATIVE_REPORTS.md', page: '/admin/reports/narrative' },
  { feature: 'looker_studio', guide: 'LOOKER_STUDIO.md', page: '/admin/integrations/looker-studio' },
];

/**
 * @summary Feature names in applyWizardSave order (single source for the save
 * case in index.ts).
 */
export const ANALITICA_FEATURES: readonly string[] = ANALITICA_MODULES.map((m) => m.feature);

/**
 * Campos declarados fuera del render porque el handler POST corre
 * parseStepFields solo cuando el paso tiene `fields` (así el checkbox
 * desmarcado llega como `false`, no como ausencia). Los nombres de campo son
 * los feature names: el save los persiste directo con setFeatureOverride, sin
 * mapping extra.
 */
const MEDIR_FIELDS: WizardField[] = ANALITICA_MODULES.filter(({ feature }) => feature === 'advanced_analytics').map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} Habilita la pantalla <a href="${page}">${page}</a> con objetivos, alertas y exportación CSV/PDF. <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

const REPORTAR_FIELDS: WizardField[] = ANALITICA_MODULES.filter(({ feature }) =>
  ['reports', 'paid_reports'].includes(feature)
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

const LOOKER_FIELDS: WizardField[] = ANALITICA_MODULES.filter(({ feature }) => feature === 'looker_studio').map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} Se administra en <a href="${page}">${page}</a>. <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

/**
 * @summary Local tutorial for the "medir" step, rendered through the shared
 * renderTutorialPanel component.
 */
const MEDIR_TUTORIAL: CredentialTutorial = {
  id: 'analitica-medir',
  platform: 'Analítica',
  panelTitle: 'Cómo usar esta función',
  summary: 'La analítica avanzada habilita la pantalla de métricas profundas: evolución en el tiempo, comparativas, objetivos, alertas y exportación de los datos.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/ANALYTICS.md',
  steps: [
    {
      title: 'PASO 1 — Activá la analítica avanzada',
      detail: 'Marcá el toggle de abajo. Con la función activa, la pantalla <strong><a href="/admin/analytics">/admin/analytics</a></strong> muestra las métricas profundas de tus cuentas conectadas.',
    },
    {
      title: 'PASO 2 — Definí objetivos',
      detail: 'En <strong><a href="/admin/analytics/goals">/admin/analytics/goals</a></strong> cargá las metas (seguidores, alcance, interacciones): el panel compara el avance real contra cada objetivo.',
    },
    {
      title: 'PASO 3 — Configurá alertas y exportá',
      detail: 'Las <strong>alertas</strong> (<a href="/admin/analytics/alerts">/admin/analytics/alerts</a>) te avisan cuando una métrica se mueve. Para presentar o archivar, exportá los datos en CSV o PDF desde la pantalla de analítica.',
    },
  ],
  pitfalls: [
    'Las métricas dependen de las cuentas conectadas: sin cuentas, la analítica no tiene nada que mostrar.',
    'Las exportaciones CSV/PDF reflejan lo que ves en pantalla: ajustá filtros y fechas antes de exportar.',
    'Las alertas avisan pero no actúan: la respuesta ante una caída sigue siendo tuya.',
  ],
};

const REPORTAR_TUTORIAL: CredentialTutorial = {
  id: 'analitica-reportar',
  platform: 'Reportes',
  panelTitle: 'Cómo usar estas funciones',
  summary: 'Los reportes convierten las métricas en informes periódicos para tu equipo o clientes; los reportes pagos son la versión profesional para entregar.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/REPORTES_TESTS.md',
  steps: [
    {
      title: 'PASO 1 — Activá las funciones de reportes',
      detail: 'Marcá abajo los toggles que vayas a usar. <strong>Reportes pagos para clientes</strong> es premium: si tu licencia no la incluye, el toggle no la prende.',
    },
    {
      title: 'PASO 2 — Probá los reportes de tests',
      detail: 'Entrá a <strong><a href="/admin/reports/tests">/admin/reports/tests</a></strong> para ver los informes de pruebas A/B y de campañas con sus resultados.',
    },
    {
      title: 'PASO 3 — Generá reportes narrativos',
      detail: 'En <strong><a href="/admin/reports/narrative">/admin/reports/narrative</a></strong> el panel arma informes redactados con tus métricas reales, listos para enviar por email a tu equipo o a clientes.',
    },
  ],
  pitfalls: [
    'Un reporte narrativo sin métricas recientes sale pobre: conectá cuentas y dejá correr algunos días antes de generarlo.',
    'El envío por email de un reporte lo dispara una persona: no hay envíos automáticos sorpresa.',
    'Los reportes pagos heredan los permisos del panel: un cliente sin acceso no ve nada aunque le llegue el email.',
  ],
};

const LOOKER_TUTORIAL: CredentialTutorial = {
  id: 'analitica-looker',
  platform: 'Looker Studio',
  panelTitle: 'Cómo usar esta integración',
  summary: 'La integración con Google Looker Studio manda tus métricas a dashboards armados en Looker Studio, para presentar resultados con el formato que quieras.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/LOOKER_STUDIO.md',
  steps: [
    {
      title: 'PASO 1 — Activá la integración',
      detail: 'Marcá el toggle de abajo para habilitar las rutas de la integración en <strong><a href="/admin/integrations/looker-studio">/admin/integrations/looker-studio</a></strong>.',
    },
    {
      title: 'PASO 2 — Creá la conexión con Google',
      detail: 'En la pantalla de la integración, creá una conexión nueva con el proyecto de Google Cloud y autorizá el acceso: el panel guarda las credenciales cifradas.',
    },
    {
      title: 'PASO 3 — Armá el dashboard en Looker Studio',
      detail: 'Con la conexión activa, usá la URL de embebido en tu reporte de Looker Studio: las métricas se sincronizan desde el panel.',
    },
  ],
  pitfalls: [
    'La conexión usa OAuth: si revocás el permiso en Google, volvé a conectar desde la pantalla de la integración.',
    'El report_id y la URL de embebido tienen que coincidir con tu reporte real de Looker Studio: un link mal copiado muestra el dashboard equivocado.',
    'La sincronización depende de las cuentas conectadas al panel: sin cuentas no hay métricas que mandar.',
  ],
};

/** @summary Boolean check tolerant to wizard_progress string round-trips. */
function isOn(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * applyAnaliticaSave - Persiste los toggles de analítica en feature_overrides.
 *
 * Cada feature presente como boolean en el body se guarda con
 * setFeatureOverride (mismo mecanismo que Módulos); ausencia = el paso no
 * participó de esta corrida: no tocar. Devuelve la lista de features que se
 * guardaron, en el orden del contrato ANALITICA_FEATURES.
 *
 * @param body - Submitted wizard data (ya normalizada por parseStepFields).
 * @returns Features que quedaron persistidas en esta corrida.
 */
export function applyAnaliticaSave(body: Record<string, unknown>): string[] {
  const saved: string[] = [];
  for (const feature of ANALITICA_FEATURES) {
    if (typeof body[feature] === 'boolean') {
      setFeatureOverride(feature, body[feature] as boolean, undefined);
      saved.push(feature);
    }
  }
  return saved;
}

/**
 * analiticaWizard - Activación guiada de analítica, reportes y Looker Studio.
 *
 * Cuatro pasos: medir (analítica avanzada), reportar (reportes y reportes
 * pagos), Looker Studio y cierre honesto con el estado que queda. Todo es
 * opt-in: finalizar sin marcar nada deja el panel exactamente como estaba.
 */
export const analiticaWizard: Wizard = {
  id: 'analitica',
  title: 'Analítica y reportes',
  description: 'Activá de a una las funciones opt-in de medición: analítica avanzada con objetivos, alertas y exportación CSV/PDF, reportes periódicos y narrativos, y la integración con Looker Studio. Cada una con su guía paso a paso.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>',
  doneUrl: '/admin/analytics',
  steps: [
    {
      id: 'medir',
      title: 'Medir',
      intro: 'Métricas profundas con objetivos, alertas y exportación CSV/PDF desde un solo panel.',
      fields: MEDIR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(MEDIR_TUTORIAL)}
        ${renderWizardFields(MEDIR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'reportar',
      title: 'Reportar',
      intro: 'Informes periódicos y narrativos para tu equipo o para clientes.',
      fields: REPORTAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(REPORTAR_TUTORIAL)}
        ${renderWizardFields(REPORTAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'looker',
      title: 'Looker Studio',
      intro: 'Mandá tus métricas a dashboards de Google Looker Studio.',
      fields: LOOKER_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(LOOKER_TUTORIAL)}
        ${infoBox('tip', 'También hay un asistente dedicado', 'Si querés conectar la cuenta de Google paso a paso, el asistente <strong>Looker Studio</strong> en la lista de asistentes te guía con las credenciales OAuth.')}
        ${renderWizardFields(LOOKER_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedaron las funciones de analítica.',
      render: (ctx: WizardStepContext) => {
        const allFields = [...MEDIR_FIELDS, ...REPORTAR_FIELDS, ...LOOKER_FIELDS];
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
