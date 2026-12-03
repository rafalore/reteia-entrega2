/**
 * contenido-avanzado.ts - Wizard de activación de las funciones de contenido.
 *
 * Asistente opt-in que prende o apaga de a una las 7 funciones avanzadas de
 * contenido (grupo 'contenido' de modules.ts: campaigns, rss_feeds,
 * ab_testing, utm_builder, link_in_bio, bulk_scheduling, coediting) usando el
 * mismo mecanismo de feature_overrides que Módulos (setFeatureOverride). Cada
 * función tiene su descripción simple (single-source desde MODULES_BY_FEATURE),
 * un link a su guía en docs/guides/ y un link a la pantalla real donde se usa.
 *
 * Los pasos "organizar" y "optimizar" embeben un tutorial corto renderizado
 * con renderTutorialPanel (credential-tutorials.ts), el mismo componente que
 * usan credentialTutorialPanel()/serviceTutorialPanel().
 *
 * The coordinator wires applyContenidoSave into applyWizardSave.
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
 * @summary Las 7 funciones de contenido gestionadas por este wizard: feature,
 * guía de ayuda y la pantalla real donde se administra (rutas verificadas en
 * src/index.ts). coediting no tiene pantalla propia: vive en el flujo de
 * revisión /admin/review/:id.
 */
export const CONTENIDO_MODULES: ReadonlyArray<{ feature: string; guide: string; page: string }> = [
  { feature: 'campaigns', guide: 'CAMPAIGNS.md', page: '/admin/campaigns' },
  { feature: 'rss_feeds', guide: 'RSS_AUTO_POSTING.md', page: '/admin/rss' },
  { feature: 'ab_testing', guide: 'AB_TESTING.md', page: '/admin/ab-tests' },
  { feature: 'utm_builder', guide: 'UTM_ROI.md', page: '/admin/utm' },
  { feature: 'link_in_bio', guide: 'LINK_IN_BIO.md', page: '/admin/link-in-bio' },
  { feature: 'bulk_scheduling', guide: 'BULK_SCHEDULE.md', page: '/admin/bulk-schedule' },
  { feature: 'coediting', guide: 'COEDITING.md', page: '/admin/review' },
];

/**
 * @summary Feature names in applyWizardSave order (single source for the save
 * case in index.ts).
 */
export const CONTENIDO_FEATURES: readonly string[] = CONTENIDO_MODULES.map((m) => m.feature);

/**
 * Campos del paso "organizar" (crear y organizar publicaciones). Declarados
 * fuera del render porque el handler POST corre parseStepFields solo cuando
 * el paso tiene `fields` (así el checkbox desmarcado llega como `false`, no
 * como ausencia). Los nombres de campo son los feature names: el save los
 * persiste directo con setFeatureOverride, sin mapping extra.
 */
const ORGANIZAR_FIELDS: WizardField[] = CONTENIDO_MODULES.filter(({ feature }) =>
  ['campaigns', 'rss_feeds', 'bulk_scheduling', 'coediting'].includes(feature)
).map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  const where = feature === 'coediting'
    ? ' Se usa dentro de la revisión de borradores (<a href="/admin/review">/admin/review</a>).'
    : ` Se administra en <a href="${page}">${page}</a>.`;
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''}${where} <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

/** @summary Campos del paso "optimizar" (medir y dirigir tráfico). */
const OPTIMIZAR_FIELDS: WizardField[] = CONTENIDO_MODULES.filter(({ feature }) =>
  ['ab_testing', 'utm_builder', 'link_in_bio'].includes(feature)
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

/**
 * @summary Local tutorial for the "organizar" step. Rendered through the
 * shared renderTutorialPanel component (same renderer as the registry-based
 * credentialTutorialPanel()/serviceTutorialPanel()).
 */
const ORGANIZAR_TUTORIAL: CredentialTutorial = {
  id: 'contenido-avanzado-organizar',
  platform: 'Crear y organizar contenido',
  panelTitle: 'Cómo usar estas funciones',
  summary: 'Campañas, fuentes RSS, carga masiva y edición en equipo son formas de crear y ordenar muchas publicaciones sin perder el control de cada una.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/CAMPAIGNS.md',
  steps: [
    {
      title: 'PASO 1 — Activá las funciones que vas a usar',
      detail: 'Marcá en la lista de abajo solo las funciones que necesitás ahora. Al finalizar quedan prendidas exactamente esas, y podés volver a este asistente para apagarlas cuando quieras.',
    },
    {
      title: 'PASO 2 — Armá tu primera campaña',
      detail: 'Entrá a <strong><a href="/admin/campaigns">/admin/campaigns</a></strong> y creá una campaña: es una carpeta con objetivo y fechas que agrupa sus publicaciones. Desde la campaña podés pedirle a la IA que genere los posts.',
    },
    {
      title: 'PASO 3 — Sumá fuentes automáticas si querés',
      detail: 'Con <strong>Fuentes RSS</strong> (<a href="/admin/rss">/admin/rss</a>) las noticias de los sitios que seguís llegan como borradores para revisar, nunca se publican solas. Con <strong>Carga masiva</strong> (<a href="/admin/bulk-schedule">/admin/bulk-schedule</a>) programás muchas publicaciones de una con una planilla.',
    },
    {
      title: 'PASO 4 — Escribí en equipo cuando haga falta',
      detail: 'La <strong>edición en equipo</strong> no tiene pantalla propia: se activa sola cuando dos personas abren el mismo borrador en <a href="/admin/review">/admin/review</a> a la vez, mostrando cambios y locks de colisión en tiempo real.',
    },
  ],
  pitfalls: [
    'Apagar una función no borra lo que ya creaste: las campañas y borradores quedan guardados por si la volvés a prender.',
    'Las fuentes RSS generan borradores, no publicaciones directas: siempre pasa primero por tu aprobación.',
    'La carga masiva prevé todo antes de confirmar: usá la vista previa y corregí la planilla antes de programar.',
  ],
};

const OPTIMIZAR_TUTORIAL: CredentialTutorial = {
  id: 'contenido-avanzado-optimizar',
  platform: 'Medir y dirigir tráfico',
  panelTitle: 'Cómo usar estas funciones',
  summary: 'Tests A/B, enlaces con seguimiento (UTM) y Link in Bio te dicen qué versión funciona mejor y de dónde viene cada visita.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/AB_TESTING.md',
  steps: [
    {
      title: 'PASO 1 — Activá las funciones que vas a usar',
      detail: 'Marcá abajo las funciones de este grupo. Igual que en el paso anterior: al finalizar quedan prendidas exactamente las que elijas.',
    },
    {
      title: 'PASO 2 — Probá dos versiones con Tests A/B',
      detail: 'Entrá a <strong><a href="/admin/ab-tests">/admin/ab-tests</a></strong>, creá un test con dos variantes del mismo mensaje y dejalas correr. El panel compara resultados y te muestra la ganadora.',
    },
    {
      title: 'PASO 3 — Creá enlaces con seguimiento',
      detail: 'En <strong><a href="/admin/utm">/admin/utm</a></strong> armá links con parámetros UTM para cada canal o campaña: las métricas te van a decir de dónde vino cada visita y qué convierte.',
    },
    {
      title: 'PASO 4 — Publicá tu Link in Bio',
      detail: 'En <strong><a href="/admin/link-in-bio">/admin/link-in-bio</a></strong> armá la página con todos tus links y desplegala para pegarla en la bio de Instagram u otras redes.',
    },
  ],
  pitfalls: [
    'Un test A/B compara variantes reales: no lo cortes a los pocos minutos, necesita volumen para decidir.',
    'Los enlaces UTM solo reportan si la gente usa exactamente el link generado: copialo desde /admin/utm, no lo reescribas a mano.',
    'El Link in Bio se despliega aparte: si cambiás los links, republicá la página para que la bio muestre la versión nueva.',
  ],
};

/** @summary Boolean check tolerant to wizard_progress string round-trips. */
function isOn(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * applyContenidoSave - Persiste los toggles de contenido en feature_overrides.
 *
 * Cada feature presente como boolean en el body se guarda con
 * setFeatureOverride (mismo mecanismo que Módulos); ausencia = el paso no
 * participó de esta corrida: no tocar. Devuelve la lista de features que se
 * guardaron, en el orden del contrato CONTENIDO_FEATURES.
 *
 * @param body - Submitted wizard data (ya normalizada por parseStepFields).
 * @returns Features que quedaron persistidas en esta corrida.
 */
export function applyContenidoSave(body: Record<string, unknown>): string[] {
  const saved: string[] = [];
  for (const feature of CONTENIDO_FEATURES) {
    if (typeof body[feature] === 'boolean') {
      setFeatureOverride(feature, body[feature] as boolean, undefined);
      saved.push(feature);
    }
  }
  return saved;
}

/**
 * contenidoAvanzadoWizard - Activación guiada de las funciones de contenido.
 *
 * Tres pasos: crear y organizar (4 toggles), medir y dirigir (3 toggles) y
 * cierre honesto con el estado que queda. Todo es opt-in: finalizar sin
 * marcar nada deja el panel exactamente como estaba.
 */
export const contenidoAvanzadoWizard: Wizard = {
  id: 'contenido-avanzado',
  title: 'Contenido avanzado',
  description: 'Activá de a una las funciones opt-in de contenido: campañas, fuentes RSS, tests A/B, enlaces con seguimiento, Link in Bio, carga masiva y edición en equipo. Cada una con su guía paso a paso.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2H2v10l9.29 9.29a1 1 0 0 0 1.42 0l8.58-8.58a1 1 0 0 0 0-1.42L12 2z"/><path d="M7 7h.01"/></svg>',
  doneUrl: '/admin/campaigns',
  steps: [
    {
      id: 'organizar',
      title: 'Crear y organizar',
      intro: 'Formas de crear, reutilizar y ordenar muchas publicaciones sin perder el control de cada una. Marcá solo las que vayas a usar.',
      fields: ORGANIZAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(ORGANIZAR_TUTORIAL)}
        ${infoBox('tip', 'Todo opt-in', 'Estas funciones se suman al creador de contenido base: ninguna es necesaria para generar y publicar. Activá solo lo que vayas a usar.')}
        ${renderWizardFields(ORGANIZAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'optimizar',
      title: 'Medir y dirigir',
      intro: 'Probá versiones, medí de dónde viene el tráfico y dale una sola dirección a tu audiencia desde la bio.',
      fields: OPTIMIZAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(OPTIMIZAR_TUTORIAL)}
        ${renderWizardFields(OPTIMIZAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedaron las funciones de contenido avanzado.',
      render: (ctx: WizardStepContext) => {
        const allFields = [...ORGANIZAR_FIELDS, ...OPTIMIZAR_FIELDS];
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
