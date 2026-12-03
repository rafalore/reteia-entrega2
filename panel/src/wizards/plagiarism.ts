/**
 * plagiarism.ts - Originality verification wizard configuration
 *
 * Defines the plagiarism and originality-checking wizard. It configures
 * a layered detection strategy using local embeddings, public web search,
 * and Copyleaks as a paid fallback. The wizard persists provider URLs and
 * encrypted API keys for use by the draft review pipeline.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext, WizardField } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * plagiarismWizard - Originality verification wizard definition.
 *
 * Enables or disables the originality panel and captures the providers
 * used to compare drafts against local and public sources.
 */
export const plagiarismWizard: Wizard = {
  id: 'plagiarism',
  title: 'Configuración de verificación de originalidad',
  description: 'Activá la verificación de originalidad y configurá los proveedores de búsqueda web y Copyleaks.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
  steps: [
    // Introduction step: explains the layered local/web/Copyleaks detection strategy.
    {
      id: 'intro',
      title: '¿Qué vas a configurar?',
      intro: 'El verificador de originalidad compara cada borrador contra el corpus local, el contexto del sitio y fuentes web.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Estrategia de capas', `
          <ul style="margin:8px 0 0 18px">
            <li><strong>Local:</strong> similitud con embeddings del corpus y del sitio (siempre disponible).</li>
            <li><strong>Web:</strong> DuckDuckGo Lite o SearxNG self-hosted para buscar coincidencias públicas.</li>
            <li><strong>Copyleaks:</strong> fallback pago con API key propia.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Antes de empezar', 'Si usás SearxNG, necesitás una instancia propia con acceso JSON. Para Copyleaks, generá una API key desde el dashboard del proveedor.')}
      `,
    },
    {
      id: 'provider',
      title: 'Proveedor por defecto',
      intro: 'Elegí el motor principal para las verificaciones.',
      fields: [
        // Toggle that enables or disables the originality panel in the review UI.
        {
          name: 'enabled',
          label: 'Activar verificación de originalidad',
          type: 'checkbox',
          value: true,
          help: 'Mostrará el panel de originalidad en /admin/review.',
        },
        // Default provider used for originality checks; 'local' avoids external API calls.
        {
          name: 'default_provider',
          label: 'Proveedor por defecto',
          type: 'select',
          required: true,
          value: 'local',
          options: [
            { value: 'local', label: 'Solo local (embeddings)' },
            { value: 'duckduckgo', label: 'DuckDuckGo Lite' },
            { value: 'searxng', label: 'SearxNG self-hosted' },
            { value: 'copyleaks', label: 'Copyleaks API' },
          ],
        },
      ],
    },
    {
      id: 'web',
      title: 'Búsqueda web',
      intro: 'Completá solo los proveedores que vayas a usar.',
      fields: [
        {
          name: 'searxng_url',
          label: 'URL de SearxNG',
          type: 'url',
          placeholder: 'https://searx.example.com',
          help: 'Solo necesario si elegiste SearxNG. Debe terminar sin barra final.',
        },
      ],
    },
    // Copyleaks is an optional paid fallback used when local and web checks are insufficient.
    {
      id: 'copyleaks',
      title: 'Copyleaks (opcional)',
      intro: 'Fallback pago. Dejá en blanco si no tenés cuenta.',
      // CW-126: embedded tutorial explains how to obtain the Copyleaks API key.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('copyleaks')}
        ${renderWizardFields([
          {
            name: 'copyleaks_endpoint',
            label: 'Endpoint Copyleaks',
            type: 'url',
            value: 'https://api.copyleaks.com/v2',
            help: 'URL base de la API de Copyleaks.',
          },
          // Copyleaks API key is encrypted at rest before database persistence.
          {
            name: 'copyleaks_api_key',
            label: 'API key Copyleaks',
            type: 'password',
            placeholder: '••••••••',
            help: 'La generás en el dashboard de Copyleaks (ver tutorial de arriba). Se cifra antes de guardarse en la base de datos.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'help',
      title: 'Documentación y próximos pasos',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Configuración lista', 'Al finalizar, los cambios se guardarán y podrás usarlos desde el panel de revisión de borradores.')}
        <p>Guías relacionadas:</p>
        <ul style="margin:8px 0 0 18px">
          <li>${officialLink('https://docs.copyleaks.com/', 'Documentación oficial de Copyleaks')}</li>
          <li>${officialLink('https://searxng.github.io/searxng/', 'Documentación de SearxNG')}</li>
        </ul>
        <p style="margin-top:12px;"><a href="/admin/help/plagiarism" target="_blank">Ver ayuda del panel →</a></p>
      `,
    },
  ],
};
