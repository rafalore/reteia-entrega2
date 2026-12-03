/**
 * conocimiento.ts - Wizard de la base de conocimiento y las funciones de
 * contexto de IA (búsqueda híbrida y grafo de conocimiento).
 *
 * Asistente opt-in que explica en criollo de qué se alimenta la IA (fuentes
 * web, archivos PDF/DOCX, preguntas frecuentes y conectores), aclara que los
 * embeddings se generan automáticamente desde los LLM configurados (sin
 * pantalla propia) y prende o apaga las dos funciones de contexto default-OFF
 * (rag_hybrid y graphrag) con el mismo mecanismo de Módulos
 * (setFeatureOverride). Cada función tiene su descripción simple
 * (single-source desde MODULES_BY_FEATURE) y un link a su guía en docs/guides/.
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
 * @summary Funciones de contexto gestionadas por este wizard: feature y guía
 * de ayuda. La guía RAG.md cubre ambas (contexto híbrido y grafo).
 */
export const CONOCIMIENTO_MODULES: ReadonlyArray<{ feature: string; guide: string }> = [
  { feature: 'rag_hybrid', guide: 'RAG.md' },
  { feature: 'graphrag', guide: 'RAG.md' },
];

/**
 * @summary Feature names in applyConocimientoSave order (single source for
 * the save case wired by the coordinator in index.ts).
 */
export const CONOCIMIENTO_FEATURES: readonly string[] = CONOCIMIENTO_MODULES.map((m) => m.feature);

/**
 * Campos del paso "funciones". Declarados fuera del render porque el handler
 * POST corre parseStepFields solo cuando el paso tiene `fields` (así el
 * checkbox desmarcado llega como `false`, no como ausencia). Los nombres de
 * campo son los feature names: applyConocimientoSave los persiste directo con
 * setFeatureOverride, sin mapping extra.
 */
const FUNCIONES_FIELDS: WizardField[] = CONOCIMIENTO_MODULES.map(({ feature, guide }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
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
 * applyConocimientoSave - Persiste las funciones de contexto elegidas.
 *
 * Mismo contrato que el case 'ia-sota' de applyWizardSave: cada checkbox
 * normalizado por parseStepFields persiste su override individual con
 * setFeatureOverride; ausencia = el paso no participó de esta corrida: no
 * tocar. Devuelve la lista de features efectivamente aplicadas.
 *
 * @param body - Datos del wizard (ya normalizados o crudos del POST).
 * @returns Features persistidos en esta corrida.
 */
export function applyConocimientoSave(body: Record<string, any>): string[] {
  const applied: string[] = [];
  for (const feature of CONOCIMIENTO_FEATURES) {
    const value = boolOrUndefined(body[feature]);
    if (value !== undefined) {
      setFeatureOverride(feature, value, undefined);
      applied.push(feature);
    }
  }
  return applied;
}

/**
 * conocimientoWizard - Configuración guiada de la base de conocimiento.
 *
 * Cuatro pasos: qué es y dónde se carga, cómo funcionan los embeddings
 * automáticos, activación opt-in de las funciones de contexto y cierre honesto
 * con el estado que queda. Finalizar sin marcar nada deja el panel igual.
 */
export const conocimientoWizard: Wizard = {
  id: 'conocimiento',
  title: 'Base de conocimiento',
  description: 'Enseñale a la IA quién es tu empresa: cargá fuentes web, archivos y preguntas frecuentes, enterate cómo se generan los embeddings automáticos y activá la búsqueda híbrida del contexto y el grafo de conocimiento.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7"/><path d="M9 11h5"/></svg>',
  steps: [
    {
      id: 'fuentes',
      title: 'Qué es y dónde se carga',
      intro: 'La base de conocimiento es la fuente de verdad que usa la IA para escribir por tu empresa: cuanto mejor cargada esté, más preciso es el contenido.',
      render: () => `
        ${infoBox('info', 'Qué podés cargar', `
          <ul>
            <li><strong>Sitio web</strong>: pegá la URL y el sistema recorre hasta 10 páginas del mismo dominio extrayendo el texto.</li>
            <li><strong>Archivos PDF / DOCX</strong>: presentaciones, manuales de marca, catálogos o propuestas reales (con texto seleccionable).</li>
            <li><strong>Preguntas guiadas</strong>: respondés en tus propias palabras y cada respuesta queda guardada como fuente.</li>
            <li><strong>Tus posts publicados</strong>: la IA aprende tu voz real de lo que ya publicaste.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Conectores automáticos', `
          <p>Si tu información vive en otro sistema, los conectores la traen sola. Todo se administra desde
          <a href="/admin/knowledge">Conocimiento de marca</a> y
          <a href="/admin/knowledge/connectors">Conectores de conocimiento</a>.
          <a href="/admin/docs/guides/conectores-conocimiento.md" target="_blank" rel="noopener">Guía paso a paso →</a></p>
        `)}
      `,
    },
    {
      id: 'embeddings',
      title: 'Embeddings automáticos',
      intro: 'Los embeddings convierten los textos en vectores para que la IA encuentre contenido similar al responder. En este panel no hay una pantalla propia para configurarlos: se generan automáticamente.',
      render: () => `
        ${infoBox('info', 'Cómo se generan', `
          <p>Se derivan de los LLM que ya tengas configurados: primero intenta con Ollama (usando el modelo de embeddings configurado en la app) y después con proveedores compatibles con OpenAI. Si ninguno responde, usa un fallback por palabras clave para que la búsqueda siga funcionando. Por eso no vas a encontrar un menú de embeddings: configurando los proveedores de IA ya alcanza.</p>
        `)}
        ${infoBox('tip', 'Querés el detalle técnico', `
          <p>La guía de embeddings explica el modelo de embeddings, el fallback y las buenas prácticas.
          <a href="/admin/docs/guides/EMBEDDINGS.md" target="_blank" rel="noopener">Guía de embeddings →</a></p>
        `)}
      `,
    },
    {
      id: 'funciones',
      title: 'Funciones de contexto',
      intro: 'Dos funciones opt-in mejoran cómo la IA usa ese conocimiento. Vienen apagadas por defecto: marcá las que quieras probar.',
      fields: FUNCIONES_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Todo opt-in', 'Nada de esto es necesario para generar contenido: la base de conocimiento ya se usa sola. Estas funciones son mejoras para probar cuando quieras ir un paso más allá.')}
        ${infoBox('tip', 'Dónde se administran después', 'La búsqueda híbrida también tiene su palanquita en <a href="/admin/settings/llm">Proveedores de IA</a>, y el grafo se explora en <a href="/admin/knowledge/graph">Grafo de conocimiento</a> (requiere el módulo activo).')}
        ${renderWizardFields(FUNCIONES_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedaron las funciones de contexto.',
      render: (ctx: WizardStepContext) => {
        const touched = FUNCIONES_FIELDS.some((f) => ctx.data[f.name] !== undefined);
        if (!touched) {
          return infoBox('warning', 'Sin cambios', 'No marcaste ninguna función: al finalizar no se toca nada y todo queda como estaba. Podés repetir este asistente cuando quieras.');
        }
        const on = FUNCIONES_FIELDS.filter((f) => boolOrUndefined(ctx.data[f.name]) === true);
        const off = FUNCIONES_FIELDS.filter((f) => boolOrUndefined(ctx.data[f.name]) !== true);
        const row = (f: WizardField) => {
          const mod = MODULES_BY_FEATURE.get(f.name);
          return `<li><strong>${f.label}</strong>${mod ? ` — ${mod.description}` : ''}</li>`;
        };
        return `
          ${infoBox('success', 'Funciones activadas', `<ul>${on.map(row).join('')}</ul>`)}
          ${off.length ? infoBox('info', 'Quedaron apagadas', `<ul>${off.map(row).join('')}</ul>`) : ''}
          <p>La base de conocimiento sigue disponible en <a href="/admin/knowledge">Conocimiento de marca</a>. Después podés prender o apagar cada función desde <a href="/admin/modules">Módulos</a>, o volviendo a este asistente.</p>
        `;
      },
    },
  ],
};
