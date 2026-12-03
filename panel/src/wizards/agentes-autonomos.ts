/**
 * agentes-autonomos.ts - Wizard del modo agentes autónomos y sus triggers.
 *
 * Asistente opt-in que explica en criollo el modo agentes autónomos
 * (agentic_runtime, premium): cadenas de pasos de IA que corren solas con un
 * tope de presupuesto y siempre frenan en una persona antes de publicar.
 * Cubre el presupuesto diario (topes de tokens y USD por día que se cargan al
 * activar el módulo) y los perfiles de autonomía (Conservador, Equilibrado,
 * Máxima), y activa el runtime y los cuatro triggers default-OFF
 * (agentic_trigger_webhook/schedule/inbox/rss) con el mismo mecanismo de
 * Módulos (setFeatureOverride). Guía de ayuda: docs/guides/AGENTIC_RUNTIME.md.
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
 * @summary Features gestionadas por este wizard: primero el runtime y después
 * los cuatro triggers, cada uno con su guía de ayuda (todas cubiertas por
 * AGENTIC_RUNTIME.md).
 */
export const AGENTES_MODULES: ReadonlyArray<{ feature: string; guide: string; requiresRuntime?: boolean }> = [
  { feature: 'agentic_runtime', guide: 'AGENTIC_RUNTIME.md' },
  { feature: 'agentic_trigger_webhook', guide: 'AGENTIC_RUNTIME.md', requiresRuntime: true },
  { feature: 'agentic_trigger_schedule', guide: 'AGENTIC_RUNTIME.md', requiresRuntime: true },
  { feature: 'agentic_trigger_inbox', guide: 'AGENTIC_RUNTIME.md', requiresRuntime: true },
  { feature: 'agentic_trigger_rss', guide: 'AGENTIC_RUNTIME.md', requiresRuntime: true },
];

/**
 * @summary Feature names in applyAgentesAutonomosSave order (single source
 * for the save case wired by the coordinator in index.ts).
 */
export const AGENTES_FEATURES: readonly string[] = AGENTES_MODULES.map((m) => m.feature);

/**
 * Campos de los pasos "activar" (runtime) y "triggers". Declarados fuera del
 * render porque el handler POST corre parseStepFields solo cuando el paso
 * tiene `fields` (así el checkbox desmarcado llega como `false`, no como
 * ausencia). Los nombres de campo son los feature names:
 * applyAgentesAutonomosSave los persiste directo con setFeatureOverride, sin
 * mapping extra.
 */
const ACTIVAR_FIELDS: WizardField[] = AGENTES_MODULES.filter((m) => !m.requiresRuntime).map(({ feature, guide }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

const TRIGGER_FIELDS: WizardField[] = AGENTES_MODULES.filter((m) => m.requiresRuntime).map(({ feature, guide, requiresRuntime }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  const dep = requiresRuntime
    ? ' <strong>Requiere el modo agentes autónomos</strong> activo; sin ese módulo no corre.'
    : '';
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''}${dep} <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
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
 * applyAgentesAutonomosSave - Persiste el runtime y los triggers elegidos.
 *
 * Mismo contrato que el case 'ia-sota' de applyWizardSave: cada checkbox
 * normalizado por parseStepFields persiste su override individual con
 * setFeatureOverride; ausencia = el paso no participó de esta corrida: no
 * tocar. Devuelve la lista de features efectivamente aplicadas.
 *
 * @param body - Datos del wizard (ya normalizados o crudos del POST).
 * @returns Features persistidos en esta corrida.
 */
export function applyAgentesAutonomosSave(body: Record<string, any>): string[] {
  const applied: string[] = [];
  for (const feature of AGENTES_FEATURES) {
    const value = boolOrUndefined(body[feature]);
    if (value !== undefined) {
      setFeatureOverride(feature, value, undefined);
      applied.push(feature);
    }
  }
  return applied;
}

/**
 * agentesAutonomosWizard - Activación guiada del modo agentes autónomos.
 *
 * Cinco pasos: qué es, presupuesto y perfiles, activación opt-in del runtime,
 * triggers opt-in y cierre honesto con el estado que queda. Finalizar sin
 * marcar nada deja el panel exactamente como estaba.
 */
export const agentesAutonomosWizard: Wizard = {
  id: 'agentes-autonomos',
  title: 'Modo agentes autónomos',
  description: 'Dejá que la IA ejecute cadenas de pasos sola (investigar, redactar, decidir) con un tope de presupuesto y tu aprobación antes de publicar. Activá el modo y los disparadores que despiertan tareas solas.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4"/><path d="M8 4h8"/><path d="M9 14h.01"/><path d="M15 14h.01"/><path d="M9 17h6"/></svg>',
  steps: [
    {
      id: 'que-es',
      title: 'Qué es el modo autónomo',
      intro: 'El modo agentes autónomos lleva la IA un paso más allá del creador de contenido: en vez de responder una pregunta por vez, ejecuta cadenas de pasos sola, guardando el resultado de cada paso para que el siguiente lo use.',
      render: () => `
        ${infoBox('info', 'Seguro por diseño', `
          <ul>
            <li>Tiene <strong>tope de presupuesto</strong>: si se agota, la tarea se pausa y te avisa en la campana del panel.</li>
            <li><strong>Nunca publica a medias</strong>: todo paso que publica contenido frena a esperar tu aprobación.</li>
            <li><strong>Si algo falla, no se pierde nada</strong>: cada paso completado queda guardado y, al reanudar, la tarea sigue desde donde quedó.</li>
          </ul>
          <p>Las tareas se crean y se ejecutan desde <a href="/admin/agentic">Goals autónomos</a>.
          <a href="/admin/docs/guides/AGENTIC_RUNTIME.md" target="_blank" rel="noopener">Guía paso a paso →</a></p>
        `)}
        ${infoBox('tip', 'Todo opt-in', 'El módulo viene apagado de fábrica y ningún preset lo prende: activarlo es una decisión explícita, justamente porque consume más recursos de IA que el resto.')}
      `,
    },
    {
      id: 'presupuesto',
      title: 'Presupuesto y perfiles',
      intro: 'Dos controles te protegen: un presupuesto diario que tope el gasto de IA, y un perfil que define cuán "osada" es la IA antes de frenar y pedirte revisión.',
      render: () => `
        ${infoBox('info', 'Presupuesto diario', `
          <p>Al activar el modo, tu cuenta recibe topes de bolsillo por defecto para cada día: <strong>1.000.000 de tokens y USD 5</strong>. Cuando la tarea llega a ese tope, <strong>se pausa en ese momento</strong> (no se pierde lo ya hecho) y te llega un aviso en la campana; al día siguiente el contador arranca de cero. El dueño de la plataforma puede ajustar los topes.</p>
        `)}
        ${infoBox('tip', 'Perfiles de autonomía', `
          <p>Elegís cuán "osada" es la IA en cada tarea:</p>
          <ul>
            <li><strong>Conservador</strong>: frena a la primera señal de problema y te pide revisión. Ideal para empezar.</li>
            <li><strong>Equilibrado</strong>: reintenta con otro enfoque una vez antes de frenar. El punto medio recomendado.</li>
            <li><strong>Máxima</strong>: insiste más veces antes de escalar a una persona. Usalo solo si ya confiás en el flujo.</li>
          </ul>
          <p>En todos los perfiles pasa lo mismo si la IA no logra completar un paso: la tarea se pausa y te avisa.</p>
        `)}
      `,
    },
    {
      id: 'activar',
      title: 'Activar el modo autónomo',
      intro: 'El modo agentes autónomos es un módulo premium que viene apagado por defecto. Marcá la casilla para habilitarlo.',
      fields: ACTIVAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Qué necesitás', 'Al menos un LLM configurado en <a href="/admin/settings/llm">Proveedores de IA</a>. Al activar el módulo se cargan los topes de presupuesto diario de tu cuenta, así el gasto queda siempre acotado.')}
        ${renderWizardFields(ACTIVAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'triggers',
      title: 'Disparadores automáticos',
      intro: 'Un trigger es lo que despierta a una tarea sin que tengas que tocar nada: un aviso de otro sistema, un horario, un mensaje de la bandeja o una noticia nueva.',
      fields: TRIGGER_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Todos piden el modo autónomos', 'Los cuatro disparadores son módulos aparte que se prenden individualmente y requieren el modo agentes autónomos activo: sin él, no corren. Cada uno tiene su nivel de autonomía y la publicación siempre frena en tu aprobación.')}
        ${infoBox('tip', 'Para probar sin riesgo', 'Empezá por un trigger de Nivel 0: el evento queda colgado y lo confirmás a mano antes de que arranque nada. Cuando el flujo te cierra, subí a Nivel 1.')}
        ${renderWizardFields(TRIGGER_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedó el modo agentes autónomos.',
      render: (ctx: WizardStepContext) => {
        const all = [...ACTIVAR_FIELDS, ...TRIGGER_FIELDS];
        const touched = all.some((f) => ctx.data[f.name] !== undefined);
        if (!touched) {
          return infoBox('warning', 'Sin cambios', 'No activaste el modo agentes autónomos ni ningún disparador: al finalizar no se toca nada y todo queda como estaba. Podés repetir este asistente cuando quieras.');
        }
        const on = all.filter((f) => boolOrUndefined(ctx.data[f.name]) === true);
        const off = all.filter((f) => boolOrUndefined(ctx.data[f.name]) !== true);
        const row = (f: WizardField) => {
          const mod = MODULES_BY_FEATURE.get(f.name);
          return `<li><strong>${f.label}</strong>${mod ? ` — ${mod.description}` : ''}</li>`;
        };
        return `
          ${on.length ? infoBox('success', 'Funciones activadas', `<ul>${on.map(row).join('')}</ul>`) : infoBox('info', 'Nada activado', 'Desmarcaste todo: el modo autónomo y los disparadores quedan apagados, como antes.')}
          ${off.length ? infoBox('info', 'Quedaron apagadas', `<ul>${off.map(row).join('')}</ul>`) : ''}
          <p>Cuando estés listo, creá tu primera tarea en <a href="/admin/agentic">Goals autónomos</a>. Después podés prender o apagar cada función de a una desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
        `;
      },
    },
  ],
};
