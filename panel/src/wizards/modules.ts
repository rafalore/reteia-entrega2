/**
 * modules.ts - Modules & functions onboarding wizard
 *
 * Guides non-technical users through a 3-step flow (company size, main goal,
 * suggested level) and ends by applying one of the module presets defined in
 * modules.ts. Every step is skippable except the final preset choice, and the
 * wizard can be re-run at any time from /admin/wizards.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';
import { PRESETS } from '../modules';

/**
 * suggestPreset - Pure mapping from onboarding answers to a preset id.
 *
 * Conservative by design: when answers are missing (skipped steps) it falls
 * back to "estandar", the middle ground that keeps the essentials on.
 *
 * @param companySize - Answer to "¿Cómo es tu empresa?".
 * @param mainGoal - Answer to "¿Qué querés lograr primero?".
 * @returns Preset id (esencial | estandar | avanzado).
 */
export function suggestPreset(companySize: string, mainGoal: string): string {
  if (mainGoal === 'ahorrar' || companySize === 'sola') return 'esencial';
  if (companySize === 'agencia') return 'avanzado';
  if (companySize === 'equipo') return 'estandar';
  return 'estandar';
}

/**
 * modulesWizard - Wizard definition for choosing the module preset.
 */
export const modulesWizard: Wizard = {
  id: 'modules',
  title: 'Módulos y funciones',
  description: 'Elegí qué funciones del sistema usar. Siempre podés encender más después desde Módulos.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  steps: [
    {
      id: 'company-size',
      title: '¿Cómo es tu empresa?',
      intro: 'Nos ayuda a sugerirte el nivel de funciones ideal. No es un compromiso: podés cambiarlo cuando quieras.',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('modules')}
        ${renderWizardFields([
          {
            name: 'company_size',
            label: 'Tamaño del equipo',
            type: 'select',
            value: 'pyme',
            options: [
              { value: 'sola', label: 'Soy una persona sola / emprendedor' },
              { value: 'pyme', label: 'PyME o emprendimiento chico' },
              { value: 'equipo', label: 'Equipo de marketing' },
              { value: 'agencia', label: 'Agencia o consultora (manejo clientes)' },
            ],
            help: 'Elegí la opción que más se parezca a tu realidad de hoy.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'main-goal',
      title: '¿Qué querés lograr primero?',
      intro: 'Con esto afinamos la sugerencia. Menos funciones activas = panel más simple de usar.',
      skippable: true,
      fields: [
        {
          name: 'main_goal',
          label: 'Objetivo principal',
          type: 'select',
          value: 'visibilidad',
          options: [
            { value: 'vender', label: 'Vender más' },
            { value: 'visibilidad', label: 'Más visibilidad en redes' },
            { value: 'atencion', label: 'Mejorar la atención al cliente' },
            { value: 'ahorrar', label: 'Ahorrar tiempo en contenido' },
          ],
          help: 'No es un examen: elegí lo que más te urge hoy. Después podés prender más funciones de a una desde Módulos, sin reiniciar nada.',
        },
      ],
    },
    {
      id: 'preset',
      title: 'Nivel de funciones',
      intro: 'Elegí un punto de partida. Después podés prender o apagar cada función individual desde Módulos.',
      render: (ctx: WizardStepContext) => {
        const suggested = suggestPreset(
          String(ctx.data.company_size || ''),
          String(ctx.data.main_goal || ''),
        );
        const presetField = {
          name: 'module_preset',
          label: 'Nivel sugerido',
          type: 'select' as const,
          required: true,
          value: ctx.data.module_preset || suggested,
          options: PRESETS.filter((p) => p.id !== 'total').map((p) => ({
            value: p.id,
            label: `${p.label} — ${p.forWho}: ${p.description}`,
          })),
          help: 'El nivel Esencial deja el panel con lo justo y necesario; Avanzado activa casi todo.',
        };
        return (
          renderWizardFields([presetField], ctx.data) +
          infoBox(
            'tip',
            'Nuestro consejo',
            `Con tus respuestas te sugerimos <strong>${suggested}</strong>. Si no estás seguro, elegí <strong>Esencial</strong>: siempre podés encender más funciones después, sin riesgo.`,
          )
        );
      },
    },
  ],
};
