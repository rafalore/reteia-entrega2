/**
 * templates.ts - Content template library onboarding wizard
 *
 * Guides administrators through the content-template workflow: selecting
 * built-in templates, seeding the library when it is empty, and navigating to
 * the template editor from the admin panel.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * templatesWizard - Wizard definition for the content template library.
 */
export const templatesWizard: Wizard = {
  id: 'templates',
  title: 'Biblioteca de plantillas de contenido',
  description: 'Aprendé a usar, crear y gestionar plantillas para acelerar la generación de contenido.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="9" y1="9" x2="15" y2="9"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="11" y2="17"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué son las plantillas?',
      intro: 'Son estructuras de prompt reutilizables organizadas por red, industria y objetivo.',
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('templates')}
        ${infoBox('info', 'Cómo se usan', `
          <ul style="margin:8px 0 0 18px">
            <li>En <strong>/admin/generate</strong> podés elegir una plantilla antes de crear contenido.</li>
            <li>Completá las variables (ej: <code>{brand}</code>, <code>{topic}</code>).</li>
            <li>Previsualizá el prompt renderizado y generá el borrador.</li>
            <li>Guardá tus propias plantillas en <strong>/admin/content-templates</strong>.</li>
          </ul>
        `)}
      `,
    },
    {
      id: 'seed',
      title: 'Plantillas por defecto',
      intro: 'El panel incluye plantillas iniciales. Podés regenerarlas si las borraste.',
      fields: [
        {
          // Only seeds defaults when the template library is empty; safe to re-run.
          name: 'seed_defaults',
          label: 'Cargar plantillas por defecto al finalizar',
          type: 'checkbox',
          value: false,
          help: 'Solo agrega plantillas si la biblioteca está vacía.',
        },
      ],
    },
    {
      id: 'help',
      title: 'Documentación',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Listo', 'Accedé a la biblioteca desde /admin/content-templates o desde el selector en /admin/generate.')}
        <p style="margin-top:12px;"><a href="/admin/help/content-templates" target="_blank">Ver ayuda del panel →</a></p>
        <p style="margin-top:8px;"><a href="/admin/content-templates" class="button">Ir a plantillas</a></p>
      `,
    },
  ],
};
