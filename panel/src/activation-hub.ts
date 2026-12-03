/**
 * activation-hub.ts - CW-130 (PARITY): the panel's own Activation Hub.
 *
 * Under the PARITY onboarding model every system owns its own Activation
 * Hub instance; shared is only the contract shape. The panel's hub is this
 * standalone page (/admin/activation): it lists the complementary
 * (opt-in) sections — redes, ads, email, CRM — as read-only state rows.
 *
 * Contract rules implemented here:
 *   - Every complementary section is OFF by default; state is read
 *     honestly from the First-Run wizard progress (the extra_* checkbox is
 *     only a marker, CW-129) — never invented.
 *   - `_NO_TOGGLE`: rows carry NO enable/disable switch. State is derived
 *     and read-only; the only action is the "Configurar" deep-link to the
 *     section's own wizard. Rendered as data-no-toggle="true" per row.
 *
 * Related files:
 *   - `src/wizards/onboarding.ts`: ONBOARDING_EXTRAS (single source of
 *     section ids, labels and wizard deep-links) + extraEnabled().
 *   - `index.ts`: GET /admin/activation + the hub card in the wizards index.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { ONBOARDING_EXTRAS, extraEnabled } from './wizards/onboarding';
import { escapeHtml, layout } from './views';

/**
 * @summary One complementary section row: honest derived state + deep-link.
 */
export interface ActivationSection {
  /** Stable cross-system id (redes | ads | email | crm). */
  id: string;
  label: string;
  description: string;
  /** Derived from the First-Run wizard progress: 'off' unless explicitly activated. */
  state: 'off' | 'on';
  /** Deep-link to the section's own wizard. */
  href: string;
  /** Deep-link CTA label (starts with "Configurar"). */
  cta: string;
}

const SECTION_DESCRIPTIONS: Record<string, string> = {
  redes: 'Publicá en Facebook, Instagram, LinkedIn y más desde el panel.',
  ads: 'Campañas de Meta/Google con presupuesto controlado desde el panel.',
  email: 'Envíos transaccionales (bienvenidas, recuperos) con tu proveedor SMTP.',
  crm: 'Sincronizá contactos y cotizaciones con tu CRM (HubSpot, Salesforce, Odoo u otro).',
};

/**
 * @summary Every complementary section with its honest state, OFF unless the
 * owner explicitly marked it in the First-Run wizard. Pure: same input,
 * same rows — the render and any consumer stay consistent.
 */
export function activationSections(data: Record<string, unknown>): ActivationSection[] {
  return ONBOARDING_EXTRAS.map((e) => ({
    id: e.id,
    label: e.label,
    description: SECTION_DESCRIPTIONS[e.id] ?? '',
    state: extraEnabled(data, e.field) ? 'on' : 'off',
    href: e.href,
    cta: e.cta,
  }));
}

/**
 * @summary Render the Activation Hub page: a read-only table of sections
 * (data-no-toggle="true" per row, no switches) with a "Configurar"
 * deep-link each, plus the link back to the First-Run wizard.
 */
export function renderActivationHubPage(
  user: { username: string; role: string },
  data: Record<string, unknown>,
): string {
  const rows = activationSections(data).map((s) => `
    <tr class="ahub-row" data-no-toggle="true" data-section-id="${escapeHtml(s.id)}" data-section-state="${s.state}">
      <td><strong>${escapeHtml(s.label)}</strong><p class="field-help">${escapeHtml(s.description)}</p></td>
      <td>${s.state === 'on'
        ? '<span class="ahub-chip ahub-chip-on">✅ Activo</span>'
        : '<span class="ahub-chip ahub-chip-off">⏸️ Apagado</span>'}</td>
      <td class="ahub-cta"><a class="button secondary" href="${escapeHtml(s.href)}">${escapeHtml(s.cta)} →</a></td>
    </tr>`).join('');
  const content = `
    <section class="hero"><h1>Centro de activación</h1>
      <p>Secciones complementarias del sistema. Todo queda <strong>apagado por defecto</strong>: se enciende recién cuando la configurás en su propio asistente.</p>
    </section>
    <table class="ahub-table">
      <thead><tr><th>Sección</th><th>Estado</th><th>Acción</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="field-help">Estos estados se leen del asistente de alta: los marcás ahí (paso «Extras») y los ves reflejados acá. <a href="/admin/onboarding">Abrir asistente de alta →</a></p>
    <style>
      .ahub-table { width: 100%; border-collapse: collapse; margin: 12px 0; }
      .ahub-table th, .ahub-table td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border, #1e293b); vertical-align: top; }
      .ahub-table .field-help { margin: 4px 0 0; }
      .ahub-chip { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 0.85rem; font-weight: 600; }
      .ahub-chip-on { background: rgba(34, 197, 94, 0.15); color: var(--success, #22c55e); }
      .ahub-chip-off { background: rgba(148, 163, 184, 0.15); color: var(--muted, #94a3b8); }
      .ahub-cta { white-space: nowrap; }
    </style>`;
  return layout('Centro de activación', content, user);
}
