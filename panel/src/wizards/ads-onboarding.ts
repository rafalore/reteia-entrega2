/**
 * ads-onboarding.ts - Advertising onboarding wizard configuration
 *
 * Defines the multi-step Ads onboarding wizard. It captures the campaign
 * goal, selected advertising platforms, OAuth test results, account
 * selections, and default campaign settings. The wizard reads and writes
 * ad account state through the local database helpers.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext, WizardField } from '../wizard-framework';
import {
  infoBox, renderWizardFields, redirectUrlBox, officialLink, stepList
} from '../wizard-framework';
import { getAdAccounts } from '../db';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * PLATFORM_ORDER - Canonical order of supported advertising platforms.
 *
 * Used to render platform checkboxes and account selectors in a stable
 * order across the onboarding flow.
 */
const PLATFORM_ORDER = ['meta_ads', 'linkedin_ads', 'x_ads', 'tiktok_ads', 'pinterest_ads'] as const;

/**
 * PLATFORM_LABELS - Human-readable names for each advertising platform.
 *
 * Maps internal channel identifiers to labels shown in the UI.
 */
const PLATFORM_LABELS: Record<string, string> = {
  meta_ads: 'Meta Ads (Facebook / Instagram)',
  linkedin_ads: 'LinkedIn Ads',
  x_ads: 'X Ads',
  tiktok_ads: 'TikTok Ads',
  pinterest_ads: 'Pinterest Ads',
};

/**
 * PLATFORM_URLS - Official advertiser console URLs for each platform.
 *
 * Used to generate external links where users create or manage app
 * credentials needed for OAuth connections.
 */
const PLATFORM_URLS: Record<string, string> = {
  meta_ads: 'https://business.facebook.com/settings/',
  linkedin_ads: 'https://www.linkedin.com/campaignmanager/',
  x_ads: 'https://ads.x.com/',
  tiktok_ads: 'https://ads.tiktok.com/',
  pinterest_ads: 'https://ads.pinterest.com/',
};

/**
 * connectedAccounts - Load active ad accounts grouped by platform.
 *
 * @returns A map from platform channel to the list of active accounts.
 *
 * Reads only active accounts from the local database and groups them so
 * the UI can tell which platforms already have a usable connection.
 */
function connectedAccounts(): Map<string, { id: number; adAccountId: string; status: string }[]> {
  const map = new Map<string, { id: number; adAccountId: string; status: string }[]>();
  for (const account of getAdAccounts({ status: 'active' })) {
    // Accumulate accounts per channel, creating a new bucket on first sight.
    const list = map.get(account.channel) || [];
    list.push({ id: account.id, adAccountId: account.ad_account_id, status: account.status });
    map.set(account.channel, list);
  }
  return map;
}

/**
 * isPlatformSelected - Determine whether a platform checkbox is selected.
 *
 * @param data - Current wizard form data.
 * @param platform - Platform channel identifier.
 * @returns True when the checkbox for the platform is checked.
 *
 * Accepts boolean true, the string '1', or the string 'on' to handle
 * different form serialization conventions.
 */
function isPlatformSelected(data: Record<string, any>, platform: string): boolean {
  return data[`platform_${platform}`] === true || data[`platform_${platform}`] === '1' || data[`platform_${platform}`] === 'on';
}

/**
 * selectedPlatforms - Return the list of platforms chosen by the user.
 *
 * @param data - Current wizard form data.
 * @returns Platforms from PLATFORM_ORDER that are selected.
 */
function selectedPlatforms(data: Record<string, any>): string[] {
  return PLATFORM_ORDER.filter((p) => isPlatformSelected(data, p));
}

/**
 * accountOptionsForPlatform - Build HTML options for a platform's ad accounts.
 *
 * @param platform - Platform channel identifier.
 * @param selectedAccountId - Optional currently selected account id.
 * @returns HTML `<option>` string for the select control.
 *
 * Reads active accounts for the requested platform from the database. If
 * no accounts exist, returns a placeholder option prompting the user to
 * connect an account first.
 */
function accountOptionsForPlatform(platform: string, selectedAccountId?: number | string): string {
  const accounts = getAdAccounts({ channel: platform, status: 'active' });
  if (!accounts.length) {
    return `<option value="">Sin cuentas conectadas</option>`;
  }
  return accounts
    .map(
      (a) =>
        `<option value="${a.id}" ${String(selectedAccountId || '') === String(a.id) ? 'selected' : ''}>${a.ad_account_id}</option>`
    )
    .join('');
}

/**
 * adsOnboardingWizard - Ads onboarding wizard definition.
 *
 * Walks users through goal selection, platform selection, OAuth
 * connection testing, account selection, and default campaign settings
 * before saving the onboarding progress.
 */
export const adsOnboardingWizard: Wizard = {
  id: 'ads-onboarding',
  title: 'Onboarding de Ads',
  description: 'Conectá tus cuentas publicitarias, configurá objetivos y empezá a impulsar contenido de forma guiada.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
  steps: [
    {
      id: 'goal',
      title: 'Objetivo principal',
      intro: 'Elegí el objetivo que mejor represente lo que querés lograr con tus campañas pagas.',
      fields: [
        {
          name: 'goal',
          label: 'Objetivo',
          type: 'select',
          required: true,
          value: 'awareness',
          options: [
            { value: 'awareness', label: 'Awareness (reconocimiento de marca)' },
            { value: 'traffic', label: 'Tráfico al sitio' },
            { value: 'engagement', label: 'Engagement (interacción)' },
            { value: 'leads', label: 'Leads' },
            { value: 'sales', label: 'Ventas' },
          ],
        },
      ],
    },
    {
      id: 'platforms',
      title: 'Plataformas publicitarias',
      intro: 'Seleccioná las redes donde querés publicar anuncios. Las plataformas sin una cuenta de Ads conectada aparecen deshabilitadas.',
      render: (ctx: WizardStepContext) => {
        // Query active accounts so platforms without a connection can be disabled.
        const connected = connectedAccounts();
        const checkboxes = PLATFORM_ORDER.map((platform) => {
          const hasAccount = (connected.get(platform)?.length || 0) > 0;
          // Platforms lacking an active account are shown disabled with a hint.
          const disabledAttr = hasAccount ? '' : 'disabled';
          const dimClass = hasAccount ? '' : 'disabled-platform';
          const checked = isPlatformSelected(ctx.data, platform) && hasAccount ? 'checked' : '';
          const hint = hasAccount ? '' : '<small style="color:var(--muted)">(sin cuenta conectada)</small>';
          return `
            <label class="checkbox-label platform-checkbox ${dimClass}">
              <input type="checkbox" name="platform_${platform}" value="1" ${checked} ${disabledAttr}>
              <span><strong>${PLATFORM_LABELS[platform]}</strong> ${hint}</span>
            </label>
          `;
        }).join('');
        return `
          ${infoBox('tip', 'Conectá primero tus cuentas', 'Si una red aparece deshabilitada, necesitás conectar la cuenta publicitaria desde el paso siguiente o desde Cuentas de Ads.')}
          <div class="platform-grid" style="display:flex;flex-direction:column;gap:12px;margin-top:16px;">
            ${checkboxes}
          </div>
          <style>
            .platform-checkbox { padding: 12px; border: 1px solid var(--border); border-radius: 8px; align-items: center; }
            .platform-checkbox input { width: 18px; height: 18px; }
            .disabled-platform { opacity: 0.6; cursor: not-allowed; background: rgba(255,255,255,0.02); }
          </style>
        `;
      },
    },
    {
      id: 'oauth',
      title: 'OAuth y prueba de conexión',
      intro: 'Conectá cada plataforma mediante OAuth y verificá la conexión antes de continuar.',
      render: (ctx: WizardStepContext) => {
        const platforms = selectedPlatforms(ctx.data);
        const tutorial = serviceTutorialPanel('ads-oauth');
        if (!platforms.length) {
          return `${tutorial}${infoBox('warning', 'Sin plataformas seleccionadas', 'Volvé al paso anterior y elegí al menos una red publicitaria.')}`;
        }
        const rows = platforms.map((platform) => {
          // OAuth test results are stored in ctx.data by platform-specific keys.
          const testKey = `test_${platform}`;
          const testResult = ctx.data[testKey];
          const resultHtml = testResult
            ? `<div class="test-result ${testResult.ok ? 'ok' : 'error'}">${testResult.ok ? '✅' : '❌'} ${testResult.message || testResult.error || ''}</div>`
            : '';
          return `
            <div class="oauth-platform-card" style="border:1px solid var(--border);border-radius:10px;padding:16px;margin-bottom:16px;">
              <h3 style="margin-top:0">${PLATFORM_LABELS[platform]}</h3>
              <p style="color:var(--muted);font-size:0.9rem">Otorgá permisos de administrador o anunciante y copiá la redirect URI en la app correspondiente.</p>
              ${redirectUrlBox(`${ctx.panelUrl}/admin/onboarding/ads/callback/${platform}`, 'Redirect URI')}
              <p>${officialLink(PLATFORM_URLS[platform], `Ir a ${PLATFORM_LABELS[platform]}`)}</p>
              <form method="POST" action="/admin/onboarding/ads/test" style="margin-top:12px;">
                <input type="hidden" name="platform" value="${platform}">
                <input type="hidden" name="_step" value="2">
                <button type="submit" class="secondary">Probar conexión</button>
              </form>
              ${resultHtml}
            </div>
          `;
        }).join('');
        return `
          ${tutorial}
          ${infoBox('info', 'Modo simulado', 'Las conexiones OAuth reales requieren apps aprobadas por cada plataforma. El botón "Probar conexión" usa el conector local para verificar que la cuenta esté configurada.')}
          ${rows}
          <style>
            .test-result { margin-top: 10px; padding: 10px; border-radius: 6px; font-size: 0.9rem; }
            .test-result.ok { background: rgba(34,197,94,0.1); border-left: 3px solid var(--success); }
            .test-result.error { background: rgba(239,68,68,0.1); border-left: 3px solid var(--danger); }
          </style>
        `;
      },
    },
    // Account selection step: dropdowns are populated from the local ad account database.
    {
      id: 'accounts',
      title: 'Selección de cuentas publicitarias',
      intro: 'Elegí la cuenta de Ads que se usará en cada plataforma seleccionada.',
      render: (ctx: WizardStepContext) => {
        const platforms = selectedPlatforms(ctx.data);
        if (!platforms.length) {
          return infoBox('warning', 'Sin plataformas seleccionadas', 'Volvé al paso anterior y elegí al menos una red publicitaria.');
        }
        const rows = platforms.map((platform) => {
          const fieldName = `account_${platform}`;
          return `
            <div class="form-group">
              <label for="${fieldName}">${PLATFORM_LABELS[platform]} · Cuenta de Ads</label>
              <select id="${fieldName}" name="${fieldName}" required>
                <option value="">Seleccionar...</option>
                ${accountOptionsForPlatform(platform, ctx.data[fieldName])}
              </select>
            </div>
          `;
        }).join('');
        return `
          ${infoBox('info', 'Cuentas disponibles', 'Los dropdowns se completan con las cuentas de Ads conectadas localmente. Si falta una cuenta, agregala desde Cuentas de Ads antes de continuar.')}
          <div style="display:flex;flex-direction:column;gap:16px;margin-top:16px;">
            ${rows}
          </div>
        `;
      },
    },
    {
      id: 'settings',
      title: 'Moneda, zona horaria, presupuesto y audiencia',
      intro: 'Configurá los valores por defecto que se usarán en tus campañas.',
      fields: [
        {
          name: 'currency',
          label: 'Moneda',
          type: 'select',
          required: true,
          value: 'USD',
          options: [
            { value: 'USD', label: 'USD - Dólar estadounidense' },
            { value: 'ARS', label: 'ARS - Peso argentino' },
            { value: 'PYG', label: 'PYG - Guaraní paraguayo' },
          ],
        },
        {
          name: 'timezone',
          label: 'Zona horaria',
          type: 'select',
          required: true,
          value: 'America/Argentina/Buenos_Aires',
          options: [
            { value: 'America/Argentina/Buenos_Aires', label: 'America/Argentina/Buenos_Aires' },
            { value: 'America/Asuncion', label: 'America/Asuncion' },
            { value: 'America/Sao_Paulo', label: 'America/Sao_Paulo' },
            { value: 'UTC', label: 'UTC' },
          ],
        },
        {
          name: 'daily_budget',
          label: 'Presupuesto diario sugerido',
          type: 'number',
          required: true,
          value: 20,
          min: 1,
          step: 0.01,
        },
        {
          name: 'suggested_audience',
          label: 'Audiencia sugerida',
          type: 'textarea',
          placeholder: 'Ej: 25-55 años, interesados en tu categoría de producto, tu ciudad...',
          rows: 4,
        },
      ] as WizardField[],
    },
    {
      id: 'review',
      title: 'Revisar y finalizar',
      intro: 'Revisá la configuración antes de guardarla.',
      render: (ctx: WizardStepContext) => {
        const platforms = selectedPlatforms(ctx.data);
        const accountLabels = platforms.map((p) => {
          const accountId = ctx.data[`account_${p}`];
          // Resolve the selected account id against active accounts in the database.
          const accounts = getAdAccounts({ channel: p, status: 'active' });
          const account = accounts.find((a) => String(a.id) === String(accountId));
          return `<li><strong>${PLATFORM_LABELS[p]}:</strong> ${account ? account.ad_account_id : 'No seleccionada'}</li>`;
        }).join('');
        return `
          ${infoBox('info', 'Resumen de configuración', 'Estos valores se guardarán como progreso del onboarding y podrás ajustarlos al crear campañas individuales.')}
          <div class="review-summary" style="background:var(--card-bg);border:1px solid var(--border);border-radius:10px;padding:16px;margin-top:16px;">
            <ul style="list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:10px;">
              <li><strong>Objetivo:</strong> ${ctx.data.goal || '-'}</li>
              <li><strong>Plataformas:</strong> ${platforms.map((p) => PLATFORM_LABELS[p]).join(', ') || '-'}</li>
              <li><strong>Cuentas:</strong><ul style="margin:6px 0 0 18px;">${accountLabels || '<li>-</li>'}</ul></li>
              <li><strong>Moneda:</strong> ${ctx.data.currency || '-'}</li>
              <li><strong>Zona horaria:</strong> ${ctx.data.timezone || '-'}</li>
              <li><strong>Presupuesto diario sugerido:</strong> ${ctx.data.daily_budget || '-'}</li>
              <li><strong>Audiencia sugerida:</strong> ${ctx.data.suggested_audience || '-'}</li>
            </ul>
          </div>
        `;
      },
    },
  ],
};

/**
 * Re-export platform utilities used by other Ads modules and tests.
 *
 * Includes the ordered platform list, display labels, and helpers for
 * parsing platform selections and building account option HTML.
 */
export { PLATFORM_ORDER, PLATFORM_LABELS, selectedPlatforms, isPlatformSelected, accountOptionsForPlatform };
