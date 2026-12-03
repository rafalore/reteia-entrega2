/**
 * byok.ts - BYOK configuration wizard (CW-84)
 *
 * Guided flow for a tenant to plug in its own LLM provider: choose provider,
 * paste credentials (API key stored encrypted, never shown again in full),
 * review and toggle ON/OFF. On finish the route runs a real connection test
 * (one ping call with timeout) before enabling the override.
 *
 * The wizard uses dedicated routes (/admin/byok) because saving and testing
 * need the request tenant context and visible Spanish feedback, which the
 * generic wizard save path cannot provide. This file only declares the
 * Wizard definition consumed by those routes.
 *
 * Related files:
 *   - `src/byok.ts`: model, encrypted vault, ping, resolver and metrics.
 *   - `src/index.ts`: dedicated GET/POST /admin/byok routes.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox,
  officialLink,
  renderWizardFields,
} from '../wizard-framework';
import { escapeHtml } from '../views';
import { BYOK_PROVIDERS, BYOK_KEY_MASK, type ByokProvider } from '../byok';
import { serviceTutorialPanel } from './service-tutorials';

function currentProvider(ctx: WizardStepContext): ByokProvider {
  const value = String(ctx.data.provider || 'openrouter');
  return (BYOK_PROVIDERS.some((p) => p.id === value) ? value : 'openrouter') as ByokProvider;
}

function providerLinks(): string {
  const items = BYOK_PROVIDERS.filter((p) => p.docsUrl)
    .map((p) => `<li>${officialLink(p.docsUrl, `${p.label}: obtener API key`)}</li>`)
    .join('');
  return `<ul class="wizard-provider-links">${items}</ul>`;
}

/**
 * @summary Saved-state summary injected into wizard data by the routes.
 */
interface SavedStatus {
  provider: ByokProvider;
  baseUrl: string;
  modelDefault: string;
  enabled: boolean;
  verifiedAt: string | null;
  lastError: string | null;
  updatedAt: string;
  hasKey: boolean;
  keyPreview: string | null;
}

function savedStatus(ctx: WizardStepContext): SavedStatus | null {
  return (ctx.data._saved as SavedStatus | null) ?? null;
}

/**
 * byokWizard - Bring your own key: proveedor LLM propio por tenant.
 */
export const byokWizard: Wizard = {
  id: 'byok',
  title: 'Tu proveedor de IA (BYOK)',
  description: 'Configurá el proveedor de modelos de lenguaje de tu empresa: las llamadas de IA del panel usarán tu API key y tu modelo.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zm0 0L19 4m-4.5 4.5L18 11"/></svg>',
  steps: [
    {
      id: 'proveedor',
      title: 'Elegir proveedor',
      intro: 'Seleccioná el proveedor de modelos de lenguaje de tu empresa. Si no configurás nada, el panel sigue usando el proveedor del sistema.',
      render: (ctx: WizardStepContext) => `
        ${renderWizardFields([
          {
            name: 'provider',
            label: 'Proveedor',
            type: 'select',
            required: true,
            value: ctx.data.provider || 'openrouter',
            options: BYOK_PROVIDERS.map((p) => ({ value: p.id, label: p.label })),
          },
        ], ctx.data)}
        ${infoBox('info', '¿Qué es BYOK?', '“Bring your own key”: cada empresa puede usar su propia cuenta de IA (su key, su modelo, su facturación) en lugar del proveedor por defecto del sistema.')}
        ${infoBox('tip', '¿No tenés API key todavía?', `Conseguila en la página oficial de tu proveedor. Recomendamos modelos económicos como ${BYOK_PROVIDERS.map((p) => p.defaultModel).filter(Boolean).slice(0, 3).join(', ')}.`)}
        ${providerLinks()}
      `,
    },
    {
      id: 'credenciales',
      title: 'Credenciales',
      intro: 'Pegá tu API key y elegí el endpoint y el modelo. La key se guarda encriptada y nunca se muestra completa después de guardar.',
      render: (ctx: WizardStepContext) => {
        const provider = currentProvider(ctx);
        const def = BYOK_PROVIDERS.find((p) => p.id === provider)!;
        const saved = savedStatus(ctx);
        const hasSavedKey = !!saved?.hasKey;
        return `
          ${serviceTutorialPanel('byok')}
          ${infoBox('info', def.label, escapeHtml(def.hint))}
          ${renderWizardFields([
            {
              name: 'api_key',
              label: def.keyRequired ? 'API key' : 'API key (opcional)',
              type: 'password',
              placeholder: hasSavedKey
                ? `${saved!.keyPreview} guardada — dejá el campo vacío para conservarla`
                : (provider === 'ollama' ? 'Sin key por defecto' : 'Pegá tu API key aquí'),
              help: hasSavedKey
                ? 'Ya tenés una key guardada. Dejá el campo vacío para conservarla; solo escribí si querés reemplazarla.'
                : 'La key se transmite solo al proveedor y se almacena encriptada (AES-256-GCM).',
            },
            {
              name: 'base_url',
              label: 'Endpoint base',
              type: 'url',
              required: true,
              value: ctx.data.base_url || saved?.baseUrl || def.defaultBaseUrl,
              placeholder: def.defaultBaseUrl || 'https://tu-servidor/v1',
              help: provider === 'custom'
                ? 'URL completa del endpoint compatible con OpenAI, incluida la versión (termina en /v1).'
                : 'Valor por defecto oficial del proveedor; solo cambialo si usás un proxy o despliegue propio.',
            },
            {
              name: 'model_default',
              label: 'Modelo',
              required: true,
              value: ctx.data.model_default || saved?.modelDefault || def.defaultModel,
              placeholder: def.defaultModel,
              help: 'Modelo recomendado por defecto (económico). Podés indicar cualquier modelo disponible en tu cuenta.',
            },
          ], ctx.data)}
          ${infoBox('warning', 'Seguridad', 'No compartas tu API key ni la subas a repositorios. El panel jamás la muestra completa después de guardar, ni en pantalla, ni en logs.')}
        `;
      },
    },
    {
      id: 'confirmacion',
      title: 'Activar y verificar',
      intro: 'Al guardar, el panel hace una llamada real de prueba a tu proveedor (con límite de tiempo). Solo se activa si la conexión funciona.',
      render: (ctx: WizardStepContext) => {
        const saved = savedStatus(ctx);
        const enabled = ctx.data.enabled === true || ctx.data.enabled === 'true' || ctx.data.enabled === 'on' || ctx.data.enabled === '1';
        const usage = (ctx.data._usage as { provider: string; calls: number }[] | undefined) ?? [];
        const events = (ctx.data._events as { event: string; detail: string; createdAt: string }[] | undefined) ?? [];
        const statusBox = !saved
          ? infoBox('info', 'Sin configuración guardada', 'Todavía no guardaste un proveedor propio: el panel usa el proveedor del sistema (fallback automático).')
          : `
            ${infoBox(saved.enabled ? 'success' : 'warning',
              saved.enabled ? 'Override activo' : 'Override inactivo',
              `Proveedor: <strong>${escapeHtml(saved.provider)}</strong> · Modelo: <strong>${escapeHtml(saved.modelDefault)}</strong> · Key: <code>${escapeHtml(saved.keyPreview || BYOK_KEY_MASK)}</code><br>
               Endpoint: <code>${escapeHtml(saved.baseUrl)}</code><br>
               ${saved.verifiedAt ? `Verificada: ${escapeHtml(saved.verifiedAt)}<br>` : ''}
               ${saved.lastError ? `<span style="color:var(--warning,#f59e0b)">Último error: ${escapeHtml(saved.lastError)}</span>` : ''}`)}
          `;
        const usageHtml = usage.length
          ? `<h3>Llamadas por proveedor (tu tenant)</h3><ul>${usage.map((u) => `<li><code>${escapeHtml(u.provider)}</code>: ${u.calls} llamada${u.calls === 1 ? '' : 's'}</li>`).join('')}</ul>`
          : '';
        const eventsHtml = events.length
          ? `<h3>Eventos recientes</h3><ul>${events.map((e) => `<li><code>${escapeHtml(e.event)}</code> — ${escapeHtml(e.detail)} <small>(${escapeHtml(e.createdAt)})</small></li>`).join('')}</ul>`
          : '';
        const quickActions = saved
          ? `
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin:14px 0 6px;">
              ${saved.enabled
                ? `<button type="submit" name="_action" value="toggle_off" formaction="/admin/byok/toggle" class="secondary">Desactivar ahora</button>`
                : `<button type="submit" name="_action" value="toggle_on" formaction="/admin/byok/toggle" class="wizard-next">Activar y probar ahora</button>`}
              <button type="submit" name="_action" value="clear" formaction="/admin/byok/clear" class="secondary" data-confirm="¿Eliminar tu proveedor BYOK? El panel volverá al proveedor del sistema.">Eliminar configuración</button>
            </div>
            <p class="field-help">«Activar y probar ahora» hace una llamada real de prueba antes de activar; si falla, queda desactivado y se muestra el motivo.</p>
          `
          : '';
        return `
          ${statusBox}
          ${renderWizardFields([
            {
              name: 'enabled',
              label: 'Usar mi proveedor para las llamadas de IA',
              type: 'checkbox',
              value: enabled,
              placeholder: 'Activar override BYOK (ON/OFF)',
            },
          ], ctx.data)}
          ${quickActions}
          ${infoBox('info', 'Fallback automático', 'Si tu proveedor falla (incluso por key vencida), el panel vuelve solo al proveedor del sistema y avisa acá. Un 401/403 desactiva tu override automáticamente para no repetir llamadas fallidas.')}
          ${usageHtml}
          ${eventsHtml}
        `;
      },
    },
  ],
};
