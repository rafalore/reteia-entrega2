/**
 * ads.ts - Ads dashboard wizard configuration
 *
 * Defines the Ads wizard shown in the Reteia admin panel. It summarises
 * connected advertising accounts and provides entry points to the Ads
 * onboarding flow and the Ads dashboard.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, stepList } from '../wizard-framework';
import { getAdAccounts } from '../db';

/**
 * adsWizard - Ads assistant wizard definition.
 *
 * Renders a read-only summary of linked ad accounts from the database
 * and links to the onboarding and account management screens.
 */
export const adsWizard: Wizard = {
  id: 'ads',
  title: 'Configuración de Ads',
  description: 'Conectá cuentas publicitarias, entendé presupuestos y creá tu primera campaña guiada.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
  steps: [
    {
      id: 'intro',
      title: 'Bienvenido a Ads',
      intro: 'El asistente de onboarding te guiará paso a paso para conectar tus cuentas publicitarias y configurar tus primeras campañas.',
      render: (ctx: WizardStepContext) => {
        // Load all ad accounts from the local database; this runs server-side during render.
        const accounts = getAdAccounts();
        // Build account rows. The status badge maps active->approved, error->rejected,
        // and any other status->pending. Falls back to a placeholder when no accounts exist.
        const rows = accounts.length
          ? accounts.map((a) => `
              <tr>
                <td>${a.channel.replace('_ads', '').toUpperCase()}</td>
                <td>${a.ad_account_id}</td>
                <td><span class="badge ${a.status === 'active' ? 'approved' : a.status === 'error' ? 'rejected' : 'pending'}">${a.status}</span></td>
                <td>${a.last_error ? `<span style="color:var(--danger)">${a.last_error}</span>` : '-'}</td>
              </tr>
            `).join('')
          : '<tr><td colspan="4">No hay cuentas de Ads conectadas todavía.</td></tr>';
        return `
          ${infoBox('info', '¿Qué podés hacer?', `
            <ul style="margin:8px 0 0 18px">
              <li>Conectar cuentas de Meta, LinkedIn, X, TikTok y Pinterest Ads.</li>
              <li>Elegir objetivos, presupuestos y audiencias sugeridas.</li>
              <li>Impulsar publicaciones orgánicas como anuncios pagos.</li>
              <li>Ver reportes combinados de alcance orgánico + métricas pagas.</li>
            </ul>
          `)}
          <div style="margin:20px 0;">
            <a href="/admin/onboarding/ads" class="button" style="font-size:1rem;padding:12px 20px;">Iniciar onboarding de Ads →</a>
          </div>
          <h3 style="margin-top:24px;">Estado de cuentas conectadas</h3>
          <div class="table-wrap" style="margin-top:12px;">
            <table>
              <thead><tr><th>Red</th><th>Ad Account ID</th><th>Estado</th><th>Error</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
          <div style="margin-top:16px;">
            <a href="/admin/ad-accounts" class="button secondary">Gestionar cuentas de Ads</a>
            <a href="/admin/ads" class="button secondary">Ir al Dashboard Ads</a>
          </div>
        `;
      },
    },
  ],
};
