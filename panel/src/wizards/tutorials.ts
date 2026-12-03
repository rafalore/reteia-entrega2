/**
 * tutorials.ts - Onboarding wizard that suggests video tutorials by role.
 *
 * This optional wizard surfaces the most relevant video tutorials from the
 * library during onboarding or from the wizards index.
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { listTutorials, getUserProgressMap } from '../tutorials';

/**
 * Categories most useful for each panel role.
 */
const ROLE_CATEGORIES: Record<string, string[]> = {
  admin: ['general', 'usuarios', 'configuracion', 'ads', 'analytics'],
  editor: ['general', 'contenido', 'calendario', 'revision', 'analytics'],
  advocate: ['general', 'advocacy', 'compartir'],
};

/**
 * tutorialsWizard - Suggests relevant video tutorials based on the user's role.
 *
 * The wizard receives the current user's role in ctx.data._role and renders a
 * personalized list of active tutorials, marking those already completed.
 */
export const tutorialsWizard: Wizard = {
  id: 'tutorials',
  title: 'Tutoriales recomendados',
  description: 'Repasá los videos guiados más relevantes para tu rol en el panel.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>',
  steps: [
    {
      id: 'recommendations',
      title: 'Videos recomendados',
      intro: 'Estos tutoriales te ayudan a empezar rápido con Reteia.',
      render: (ctx: WizardStepContext) => {
        const role = String(ctx.data._role || 'editor');
        const userId = Number(ctx.data._userId) || 0;
        const categories = ROLE_CATEGORIES[role] || ROLE_CATEGORIES.editor;
        const all = listTutorials({ activeOnly: true }).tutorials;
        const progress = userId > 0 ? getUserProgressMap(userId) : new Map<number, number>();

        const recommended = all.filter((t) => categories.includes(t.category));
        const others = all.filter((t) => !categories.includes(t.category));
        const ordered = [...recommended, ...others];

        function renderList(items: typeof all): string {
          if (!items.length) return '<p>No hay tutoriales disponibles.</p>';
          return `<ul class="wizard-tutorial-list">
            ${items.map((t) => {
              const pct = progress.get(t.id) ?? 0;
              const done = pct >= 100 ? ' ✅' : '';
              const duration = `${Math.floor(t.duration_seconds / 60)}:${String(t.duration_seconds % 60).padStart(2, '0')}`;
              return `<li>
                <a href="/admin/tutorials/${t.id}" target="_blank" rel="noopener noreferrer">${t.title}</a>
                <small>(${t.category} · ${duration})${done}</small>
              </li>`;
            }).join('')}
          </ul>`;
        }

        return `
          ${infoBox('tip', 'Recomendaciones para vos', `
            Según tu rol <strong>${role}</strong> te sugerimos empezar por los tutoriales de
            ${categories.join(', ')}.
          `)}
          <h3>Recomendados</h3>
          ${renderList(recommended)}
          ${others.length ? `<h3>Otros tutoriales</h3>${renderList(others)}` : ''}
          ${renderWizardFields([
            { name: 'started_tutorial', label: 'Ya revisé al menos un tutorial', type: 'checkbox', help: 'Marcá esta casilla para registrar que comenzaste el recorrido.' },
          ], ctx.data)}
          <style>
            .wizard-tutorial-list { list-style: none; margin: 12px 0; padding: 0; }
            .wizard-tutorial-list li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--border, #1e293b); border-radius: 8px; margin-bottom: 8px; }
            .wizard-tutorial-list a { font-weight: 600; }
            .wizard-tutorial-list small { color: var(--muted, #94a3b8); white-space: nowrap; }
          </style>
        `;
      },
    },
  ],
};
