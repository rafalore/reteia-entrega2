/**
 * api-acceso.ts - Wizard de acceso API para otros sistemas.
 *
 * Asistente opt-in que explica en criollo qué es una API y para qué la usaría
 * una empresa no técnica, activa el módulo premium `api_access` con el mismo
 * mecanismo de Módulos (setFeatureOverride) y muestra dónde se genera y
 * revoca la API key con la que otro sistema se identifica (pantalla de la
 * extensión de navegador, src/api-keys.ts). La descripción del módulo sale
 * single-source desde MODULES_BY_FEATURE y la referencia de endpoints vive en
 * docs/guides/API_REFERENCE.md.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { MODULES_BY_FEATURE } from '../modules';
import { setFeatureOverride } from '../db';

/**
 * @summary Feature gestionada por este wizard (módulo premium de Acceso API).
 */
export const API_ACCESO_FEATURES: readonly string[] = ['api_access'];

/**
 * Campos del paso "activar". Declarados fuera del render porque el handler
 * POST corre parseStepFields solo cuando el paso tiene `fields` (así el
 * checkbox desmarcado llega como `false`, no como ausencia). El nombre de
 * campo es el feature name: applyApiAccesoSave lo persiste directo con
 * setFeatureOverride, sin mapping extra.
 */
const ACTIVAR_FIELDS: WizardField[] = API_ACCESO_FEATURES.map((feature) => {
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
 * applyApiAccesoSave - Persiste la activación del acceso API.
 *
 * Mismo contrato que el case 'ia-sota' de applyWizardSave: el checkbox
 * normalizado por parseStepFields persiste su override con setFeatureOverride;
 * ausencia = el paso no participó de esta corrida: no tocar. Devuelve la lista
 * de features efectivamente aplicadas.
 *
 * @param body - Datos del wizard (ya normalizados o crudos del POST).
 * @returns Features persistidos en esta corrida.
 */
export function applyApiAccesoSave(body: Record<string, any>): string[] {
  const applied: string[] = [];
  for (const feature of API_ACCESO_FEATURES) {
    const value = boolOrUndefined(body[feature]);
    if (value !== undefined) {
      setFeatureOverride(feature, value, undefined);
      applied.push(feature);
    }
  }
  return applied;
}

/**
 * apiAccesoWizard - Activación guiada del acceso API.
 *
 * Cuatro pasos: qué es una API en criollo, activación opt-in del módulo,
 * dónde se maneja la API key y cierre honesto con el estado que queda.
 * Finalizar sin activar deja el panel exactamente como estaba.
 */
export const apiAccesoWizard: Wizard = {
  id: 'api-acceso',
  title: 'Acceso API para otros sistemas',
  description: '¿Querés que otro sistema hable con el panel sin usar la pantalla? Activá el acceso API, enterate qué es una clave API y dónde gestionarla, con explicaciones en criollo.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  steps: [
    {
      id: 'que-es',
      title: '¿Qué es una API?',
      intro: 'Una API es la forma en que dos sistemas se hablan entre sí sin que una persona toque nada en el medio.',
      render: () => `
        ${infoBox('info', 'En criollo', `
          <p>El panel tiene pantallas para las personas. La API es la puerta de servicio para los programas: otro sistema puede pedirle cosas al panel — crear un borrador, consultar publicaciones — con un pedido automático en vez de hacer clic en botones.</p>
        `)}
        ${infoBox('tip', '¿Para qué la usarías?', `
          <ul>
            <li><strong>Extensión de navegador</strong>: clippeás una noticia y llega como borrador listo para revisar.</li>
            <li><strong>Tu sistema de gestión</strong>: cuando entra un pedido, avisa al panel para que genere el contenido del caso.</li>
            <li><strong>Otros programas internos</strong>: consultan datos del panel sin entrar a la pantalla.</li>
          </ul>
          <p>La referencia completa de endpoints para quien integre está en la
          <a href="/admin/docs/guides/API_REFERENCE.md" target="_blank" rel="noopener">guía de referencia de API →</a></p>
        `)}
      `,
    },
    {
      id: 'activar',
      title: 'Activar el acceso API',
      intro: 'El acceso API es un módulo premium que viene apagado por defecto. Marcá la casilla para permitir que otros sistemas se conecten.',
      fields: ACTIVAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Todo opt-in', 'Sin activar este módulo, la API pública no se expone: el panel sigue funcionando igual para las personas. Activarlo solo habilita la puerta; cada sistema que entra necesita además su clave.')}
        ${renderWizardFields(ACTIVAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'api-keys',
      title: 'La clave API',
      intro: 'La clave API es la "llave" con la que un sistema externo se identifica al llamar al panel: sin clave válida la puerta no abre.',
      render: () => `
        ${infoBox('info', 'Cómo se maneja', `
          <ol class="wizard-step-instructions">
            <li>Entrá a <a href="/admin/extension">Extensión de navegador</a>: ahí viven la generación y la revocación de claves.</li>
            <li>Tocá <strong>Generar clave</strong>: se crea una clave larga que empieza con <code>rk_</code>.</li>
            <li><strong>Copiala en el momento</strong>: por seguridad se muestra una sola vez; después el panel guarda solo un resumen irreversible.</li>
            <li>Pegala en el sistema que va a llamar al panel. Si la perdés o querés cortar el acceso, revocála y generá una nueva: la vieja deja de funcionar enseguida.</li>
          </ol>
        `)}
        ${infoBox('warning', 'Tratá la clave como una contraseña', 'Quien la tenga puede usar la API en tu nombre. No la pegues en documentos compartidos ni en capturas de pantalla, y revocá cualquier clave que ya no uses.')}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedó el acceso API.',
      render: (ctx: WizardStepContext) => {
        const touched = ACTIVAR_FIELDS.some((f) => ctx.data[f.name] !== undefined);
        const on = ACTIVAR_FIELDS.filter((f) => boolOrUndefined(ctx.data[f.name]) === true);
        if (!touched) {
          return infoBox('warning', 'Sin cambios', 'No activaste el acceso API: al finalizar no se toca nada y la puerta sigue cerrada, como estaba. Podés repetir este asistente cuando quieras.');
        }
        const mod = MODULES_BY_FEATURE.get('api_access');
        if (!on.length) {
          return `
            ${infoBox('info', 'Quedó apagado', 'Desmarcaste la casilla: el acceso API queda apagado y la puerta sigue cerrada, como antes.')}
            <p>Podés prenderlo cuando quieras desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
          `;
        }
        return `
          ${infoBox('success', 'Acceso API activado', `<p><strong>${ACTIVAR_FIELDS[0].label}</strong>${mod ? ` — ${mod.description}` : ''}</p>`)}
          <p>El siguiente paso es generar la clave desde <a href="/admin/extension">Extensión de navegador</a> y pegarla en el sistema que va a integrar. Si algo falla, la referencia de endpoints está en la <a href="/admin/docs/guides/API_REFERENCE.md" target="_blank" rel="noopener">guía de API →</a></p>
          <p>Después podés prender o apagar el módulo desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
        `;
      },
    },
  ],
};
