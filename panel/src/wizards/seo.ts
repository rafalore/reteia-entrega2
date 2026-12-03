/**
 * seo.ts - SEO wizard configuration
 *
 * Defines the SEO assistant wizard steps, including optional integrations
 * with Google Search Console, DataForSEO, and Google Trends. The wizard
 * collects credentials and site metadata from users in the Reteia admin
 * panel and persists encrypted configuration for downstream SEO analysis.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink, codeBlock, renderWizardFields } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * seoWizard - SEO assistant wizard definition.
 *
 * Guides users through connecting optional SEO data providers and
 * collecting the credentials required by the SEO analysis pipeline.
 */
export const seoWizard: Wizard = {
  id: 'seo',
  title: 'Configuración del asistente SEO',
  description: 'Conectá Google Search Console, DataForSEO y Google Trends para enriquecer el análisis SEO.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h3"/><path d="M20 7V4h-3"/><path d="M4 17v3h3"/><path d="M20 17v3h-3"/><circle cx="12" cy="12" r="4"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué vas a configurar?',
      intro: 'El asistente SEO evalúa títulos, meta descriptions, headings, densidad de keywords y legibilidad.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Integraciones opcionales', `
          <ul style="margin:8px 0 0 18px">
            <li><strong>Google Search Console:</strong> queries reales de tu sitio.</li>
            <li><strong>DataForSEO:</strong> volumen de búsqueda y competencia.</li>
            <li><strong>Google Trends:</strong> interés temporal de keywords.</li>
          </ul>
        `)}
        <p style="margin-top:12px;">Las credenciales se cifran antes de guardarse.</p>
      `,
    },
    {
      id: 'gsc',
      title: 'Google Search Console',
      intro: 'Subí el JSON de la cuenta de servicio y la URL de la propiedad.',
      // CW-126: embedded tutorial walks through the service account setup.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('seo')}
        ${renderWizardFields([
          // Service account JSON contains private credentials and is encrypted at rest.
          {
            name: 'gsc_service_account_json',
            label: 'Service account JSON',
            type: 'textarea',
            rows: 5,
            placeholder: '{ "type": "service_' + 'account", ... }',
            help: 'Ver el tutorial de arriba: el JSON se descarga desde Google Cloud → APIs y servicios → Credenciales → tu cuenta de servicio.',
          },
          {
            name: 'gsc_site_url',
            label: 'Site URL',
            type: 'text',
            placeholder: 'sc-domain:example.com o https://example.com/',
            help: 'Formato aceptado: sc-domain: o https:// completo.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'dataforseo',
      title: 'DataForSEO',
      intro: 'Credenciales de DataForSEO para sugerencias de keywords.',
      fields: [
        {
          name: 'dataforseo_login',
          label: 'Login',
          type: 'text',
          placeholder: 'usuario',
          help: 'Tu usuario de dataforseo.com: te lo asignan al crear la cuenta.',
        },
        // DataForSEO password is encrypted before persistence.
        {
          name: 'dataforseo_password',
          label: 'Password',
          type: 'password',
          placeholder: '••••••••',
          help: 'La de tu cuenta DataForSEO. Se cifra antes de guardarse.',
        },
      ],
    },
    {
      id: 'trends',
      title: 'Google Trends',
      intro: 'API key opcional para Trends (si tu organización tiene acceso).',
      fields: [
        // Google Trends API key is optional and encrypted when provided.
        {
          name: 'google_trends_api_key',
          label: 'API key Google Trends',
          type: 'password',
          placeholder: 'opcional',
          help: 'Opcional: solo si tu organización tiene una API key habilitada para Google Trends.',
        },
      ],
    },
    {
      id: 'help',
      title: 'Documentación',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Configuración lista', 'Podés abrir el asistente desde /admin/seo-assistant o usar el panel dentro de /admin/review.')}
        <ul style="margin:8px 0 0 18px">
          <li>${officialLink('https://support.google.com/webmasters/answer/10227574', 'Crear cuenta de servicio de GSC')}</li>
          <li>${officialLink('https://docs.dataforseo.com/', 'DataForSEO docs')}</li>
        </ul>
        <p style="margin-top:12px;"><a href="/admin/help/seo-assistant" target="_blank">Ver ayuda del panel →</a></p>
      `,
    },
  ],
};
