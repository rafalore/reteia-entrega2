/**
 * marca-blanca.ts - Wizard de marca blanca (revender el panel con tu marca).
 *
 * Asistente opt-in que explica en criollo qué es revender el panel con marca
 * propia (login sin el pie de Reteia, la app instalable con tu nombre e
 * íconos, emails y vistas de cliente con tu identidad), qué se necesita para
 * que quede bien (módulo premium `white_label` activo + marca configurada en
 * /admin/brand) y activa el módulo con el mismo mecanismo de Módulos
 * (setFeatureOverride). No hay una guía dedicada a marca blanca en
 * docs/guides/: este wizard es la explicación, y embebe el tutorial corto de
 * configuración de marca existente (serviceTutorialPanel('brand')).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { MODULES_BY_FEATURE } from '../modules';
import { setFeatureOverride } from '../db';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * @summary Feature gestionada por este wizard (módulo premium de Marca blanca).
 */
export const MARCA_BLANCA_FEATURES: readonly string[] = ['white_label'];

/**
 * Campos del paso "activar". Declarados fuera del render porque el handler
 * POST corre parseStepFields solo cuando el paso tiene `fields` (así el
 * checkbox desmarcado llega como `false`, no como ausencia). El nombre de
 * campo es el feature name: applyMarcaBlancaSave lo persiste directo con
 * setFeatureOverride, sin mapping extra.
 */
const ACTIVAR_FIELDS: WizardField[] = MARCA_BLANCA_FEATURES.map((feature) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} Es un módulo premium: necesita una licencia que lo incluya.`,
  };
});

/**
 * @summary Boolean tolerant to wizard_progress string round-trips: devuelve
 * undefined solo cuando el valor es ausencia real (el paso no participó).
 */
function boolOrUndefined(value: unknown): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (value === true || value === 1 || value === '1' || value === 'true' || value === 'on') return true;
  if (value === false || value === 0 || value === '0' || value === 'false' || value === '') return false;
  return undefined;
}

/**
 * applyMarcaBlancaSave - Persiste la activación de la marca blanca.
 *
 * Mismo contrato que el case 'ia-sota' de applyWizardSave: el checkbox
 * normalizado por parseStepFields persiste su override con setFeatureOverride;
 * ausencia = el paso no participó de esta corrida: no tocar. Devuelve la lista
 * de features efectivamente aplicadas.
 *
 * @param body - Datos del wizard (ya normalizados o crudos del POST).
 * @returns Features persistidos en esta corrida.
 */
export function applyMarcaBlancaSave(body: Record<string, any>): string[] {
  const applied: string[] = [];
  for (const feature of MARCA_BLANCA_FEATURES) {
    const value = boolOrUndefined(body[feature]);
    if (value !== undefined) {
      setFeatureOverride(feature, value, undefined);
      applied.push(feature);
    }
  }
  return applied;
}

/**
 * marcaBlancaWizard - Activación guiada de la marca blanca.
 *
 * Tres pasos: qué es revender con tu marca (con el tutorial de configuración
 * de marca embebido), activación opt-in del módulo y cierre honesto con el
 * estado que queda. Finalizar sin activar deja el panel exactamente como
 * estaba.
 */
export const marcaBlancaWizard: Wizard = {
  id: 'marca-blanca',
  title: 'Marca blanca',
  description: 'Revendé el panel con la marca de tu empresa: que tus clientes vean tu nombre, tus colores y tu logo en el login, la app instalable, los emails y las vistas de cliente.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 7.7l5.4-.8z"/></svg>',
  steps: [
    {
      id: 'que-es',
      title: 'Qué es la marca blanca',
      intro: 'La marca blanca te permite ofrecer el panel como si fuera tuyo: tus clientes ven tu empresa en cada pantalla, no a quien fabricó el software.',
      render: () => `
        ${serviceTutorialPanel('brand')}
        ${infoBox('info', 'Qué cambia para tus clientes', `
          <ul>
            <li><strong>Login</strong>: la pantalla de entrada muestra tu marca y no el pie «Powered by Reteia».</li>
            <li><strong>App instalable</strong>: el nombre, los colores y los íconos de la app son los de tu empresa.</li>
            <li><strong>Emails y vistas de cliente</strong>: las notificaciones y los enlaces de revisión llevan tu identidad.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Requisito previo: tu marca cargada', 'Antes de activar la marca blanca, configurá nombre, logo, colores y textos de tu empresa en <a href="/admin/brand">Marca</a>: la marca blanca toma todo de ahí. Si falta algo, la app muestra la marca por defecto.')}
      `,
    },
    {
      id: 'activar',
      title: 'Activar la marca blanca',
      intro: 'La marca blanca es un módulo premium que viene apagado por defecto. Marcá la casilla para que el panel use tu marca en todas las pantallas.',
      fields: ACTIVAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Todo opt-in', 'Sin activar este módulo, el panel muestra la marca de fábrica en el login, la app y los emails, como siempre. Activarlo solo cambia lo que ven tus clientes: nada de cómo funciona el panel.')}
        ${renderWizardFields(ACTIVAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedó la marca blanca.',
      render: (ctx: WizardStepContext) => {
        const touched = ACTIVAR_FIELDS.some((f) => ctx.data[f.name] !== undefined);
        if (!touched) {
          return infoBox('warning', 'Sin cambios', 'No activaste la marca blanca: al finalizar no se toca nada y el panel sigue mostrando la marca de fábrica, como estaba. Podés repetir este asistente cuando quieras.');
        }
        const on = boolOrUndefined(ctx.data.white_label) === true;
        return on
          ? `
            ${infoBox('success', 'Marca blanca activada', 'Al finalizar, el módulo queda prendido y el panel usa tu marca en el login, la app instalable, los emails y las vistas de cliente.')}
            <p>Si algo se ve con la marca de fábrica, revisá que nombre, logo y colores estén cargados en <a href="/admin/brand">Marca</a> y que el navegador no tenga la página cacheada (cerrá las pestañas y volvé a entrar).</p>
            <p>Podés apagarla cuando quieras desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
          `
          : `
            ${infoBox('info', 'Quedó apagada', 'Desmarcaste la casilla: la marca blanca queda apagada y el panel muestra la marca de fábrica, como antes.')}
            <p>Podés prenderla cuando quieras desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
          `;
      },
    },
  ],
};
