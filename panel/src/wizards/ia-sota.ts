/**
 * ia-sota.ts - Wizard de activación de los módulos de IA avanzados (SOTA).
 *
 * Asistente opt-in que prende o apaga de a uno los 9 módulos IA default-OFF
 * (rag_hybrid, graphrag, evals, observabilidad, tool_intent_guard, reflexion,
 * tot_planner, lora_adapters, slm_precompress) usando el mismo mecanismo de
 * feature_overrides que Módulos (setFeatureOverride en applyWizardSave, caso
 * 'ia-sota'). Cada módulo tiene su descripción simple (single-source desde
 * MODULES_BY_FEATURE), un link a su guía en docs/guides/ y — cuando aplica —
 * la nota de que requiere el modo agentes autónomos (agentic_runtime), que en
 * el código solo corre bajo rutas agénticas gated fail-closed
 * (agentic-routes.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { MODULES_BY_FEATURE } from '../modules';

/**
 * @summary Los 9 módulos IA SOTA gestionados por este wizard: feature, guía de
 * ayuda y —para los que viven dentro del runtime agéntico— el flag de
 * dependencia con el modo agentes autónomos.
 */
export const IA_SOTA_MODULES: ReadonlyArray<{ feature: string; guide: string; requiresAgentic?: boolean }> = [
  { feature: 'rag_hybrid', guide: 'RAG.md' },
  { feature: 'graphrag', guide: 'RAG.md' },
  { feature: 'evals', guide: 'EVALUACIONES.md' },
  { feature: 'observabilidad', guide: 'OBSERVABILIDAD.md' },
  { feature: 'tool_intent_guard', guide: 'PERMISOS_INTENCION.md' },
  { feature: 'reflexion', guide: 'REFLEXION.md', requiresAgentic: true },
  { feature: 'tot_planner', guide: 'TOT_PLANNER.md', requiresAgentic: true },
  { feature: 'lora_adapters', guide: 'LORA_ADAPTERS.md' },
  { feature: 'slm_precompress', guide: 'SLM_PRECOMPRESION.md' },
];

/**
 * @summary Feature names in applyWizardSave order (single source for the save
 * case in index.ts).
 */
export const IA_SOTA_FEATURES: readonly string[] = IA_SOTA_MODULES.map((m) => m.feature);

/**
 * Campos del paso "modulos". Declarados fuera del render porque el handler
 * POST corre parseStepFields solo cuando el paso tiene `fields` (así el
 * checkbox desmarcado llega como `false`, no como ausencia). Los nombres de
 * campo son los feature names: applyWizardSave los persiste directo con
 * setFeatureOverride, sin mapping extra.
 */
const MODULOS_FIELDS: WizardField[] = IA_SOTA_MODULES.map(({ feature, guide, requiresAgentic }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  const dep = requiresAgentic
    ? ' <strong>Requiere el modo agentes autónomos</strong> activo (se prende desde Módulos); sin ese módulo no corre.'
    : '';
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''}${dep} <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

/** @summary Boolean check tolerant to wizard_progress string round-trips. */
function isOn(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * iaSotaWizard - Activación guiada de los módulos de IA avanzados.
 *
 * Dos pasos: elegir las funciones (con guía de cada una) y cierre honesto con
 * el estado que queda. Todo es opt-in: finalizar sin marcar nada deja el
 * panel exactamente como estaba.
 */
export const iaSotaWizard: Wizard = {
  id: 'ia-sota',
  title: 'Funciones avanzadas de IA',
  description: 'Activá de a una las funciones de IA opt-in: búsqueda híbrida del contexto, grafo de conocimiento, evaluaciones, observabilidad, permisos por intención, planificación con alternativas, aprendizaje del revisor, ajuste fino de marca y pre-compresión del contexto con IA local. Cada una con su guía paso a paso.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 1 4 4v1a4 4 0 0 1 2 4.5V13a6 6 0 0 1-12 0v-1.5A4 4 0 0 1 8 7V6a4 4 0 0 1 4-4z"/><path d="M9 21h6"/><path d="M12 17v4"/></svg>',
  steps: [
    {
      id: 'modulos',
      title: 'Elegí las funciones',
      intro: 'Las 9 funciones avanzadas de IA vienen apagadas por defecto. Marcá las que quieras probar: al finalizar quedan prendidas exactamente esas, y podés volver a este asistente para apagarlas cuando quieras.',
      fields: MODULOS_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Todo opt-in', 'Estas funciones están separadas del creador de contenido base: nada de esto es necesario para generar y publicar. Activá solo lo que vayas a usar.')}
        ${infoBox('tip', 'Dos funciones piden el modo agentes autónomos', 'La planificación con alternativas y el aprendizaje del revisor solo corren con el <strong>modo agentes autónomos</strong> activo (se prende desde Módulos). El resto funciona sin ese requisito.')}
        ${renderWizardFields(MODULOS_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedaron las funciones avanzadas de IA.',
      render: (ctx: WizardStepContext) => {
        const touched = MODULOS_FIELDS.some((f) => ctx.data[f.name] !== undefined);
        if (!touched) {
          return infoBox('warning', 'Sin cambios', 'No marcaste ninguna función: al finalizar no se toca nada y todo queda como estaba. Podés repetir este asistente cuando quieras.');
        }
        const on = MODULOS_FIELDS.filter((f) => isOn(ctx.data[f.name]));
        const off = MODULOS_FIELDS.filter((f) => !isOn(ctx.data[f.name]));
        const row = (f: WizardField) => {
          const mod = MODULES_BY_FEATURE.get(f.name);
          return `<li><strong>${f.label}</strong>${mod ? ` — ${mod.description}` : ''}</li>`;
        };
        return `
          ${infoBox('success', 'Funciones activadas', `<ul>${on.map(row).join('')}</ul>`)}
          ${off.length ? infoBox('info', 'Quedaron apagadas', `<ul>${off.map(row).join('')}</ul>`) : ''}
          <p>Después podés prender o apagar cada función de a una desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
        `;
      },
    },
  ],
};
