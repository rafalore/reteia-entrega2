/**
 * research.ts - Research and citations wizard configuration
 *
 * Defines the research assistant wizard used to configure web search
 * providers (SearxNG, DuckDuckGo, Tavily, SerpAPI, Firecrawl) that
 * enrich drafts with sourced citations. The wizard stores provider
 * endpoints and encrypted API keys for the Reteia content pipeline.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * researchWizard - Research assistant wizard definition.
 *
 * Lets operators choose a default search provider and supply credentials
 * for third-party research APIs used during draft generation.
 */
export const researchWizard: Wizard = {
  id: 'research',
  title: 'Configuración de investigación y citas',
  description: 'Conectá motores de búsqueda web y scrapeo para enriquecer borradores con fuentes confiables.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué vas a configurar?',
      intro: 'El asistente de investigación busca en la web por vos y agrega las fuentes citadas al final del texto que genera.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'No necesitás NADA para empezar', 'El modo gratuito ya anda: con DuckDuckGo Lite el asistente busca sin API key y sin registrarte en nada. Las APIs de abajo son mejoras opcionales.')}
        ${infoBox('info', 'Proveedores disponibles', `
          <ul style="margin:8px 0 0 18px">
            <li><strong>DuckDuckGo Lite:</strong> gratuito, sin API key. Es el punto de entrada recomendado.</li>
            <li><strong>Tavily:</strong> resultados optimizados para IA, con plan gratis.</li>
            <li><strong>SerpAPI:</strong> resultados de Google.</li>
            <li><strong>Firecrawl:</strong> convierte páginas web en texto limpio.</li>
            <li><strong>SearxNG:</strong> motor de búsqueda auto-hospedado (solo para quien ya lo tenga).</li>
          </ul>
        `)}
      `,
    },
    {
      id: 'provider',
      title: 'Proveedor por defecto',
      intro: 'Elegí el motor que se va a usar primero cada vez que el asistente investigue.',
      fields: [
        {
          name: 'default_provider',
          label: 'Proveedor por defecto',
          type: 'select',
          required: true,
          value: 'duckduckgo',
          options: [
            { value: 'searxng', label: 'SearxNG (self-hosted)' },
            { value: 'duckduckgo', label: 'DuckDuckGo Lite' },
            { value: 'tavily', label: 'Tavily' },
            { value: 'serpapi', label: 'SerpAPI' },
            { value: 'firecrawl', label: 'Firecrawl' },
          ],
          help: '¿No sabés cuál? Usá DuckDuckGo Lite: gratis, sin API key, sin registrarte en nada. Elegí Tavily (plan gratis de 1000 créditos/mes) cuando quieras mejores resultados con IA.',
        },
      ],
    },
    {
      id: 'searxng',
      title: 'SearxNG',
      intro: 'Solo si elegiste SearxNG arriba. Si no sabés qué es, seguí de largo con «Saltar este paso».',
      skippable: true,
      fields: [
        {
          name: 'searxng_url',
          label: 'URL de SearxNG',
          type: 'url',
          placeholder: 'https://searx.example.com',
          help: 'Instancia propia con formato JSON habilitado.',
        },
      ],
    },
    {
      id: 'apis',
      title: 'APIs de terceros',
      intro: 'Completá las credenciales de los servicios que vayas a usar.',
      skippable: true,
      // CW-126: embedded tutorial explains how to obtain each API key.
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Todo lo de abajo es OPCIONAL', 'Si no tenés ninguna cuenta, seguí sin cargar nada: con DuckDuckGo Lite el asistente ya funciona. Volvé a este paso cuando quieras sumar un proveedor.')}
        ${serviceTutorialPanel('research')}
        ${renderWizardFields([
          // Tavily API key is encrypted at rest.
          {
            name: 'tavily_api_key',
            label: 'Tavily API key',
            type: 'password',
            placeholder: 'tvly-...',
            help: 'La generás en tu cuenta de Tavily, en app.tavily.com (ver el tutorial de arriba). Se cifra antes de guardarse.',
          },
          {
            name: 'serpapi_api_key',
            label: 'SerpAPI key',
            type: 'password',
            placeholder: '...',
            help: 'La copiás de tu dashboard de SerpAPI, en serpapi.com (ver el tutorial de arriba).',
          },
          // Firecrawl defaults to the official hosted endpoint; can be overridden for self-hosted instances.
          {
            name: 'firecrawl_endpoint',
            label: 'Firecrawl endpoint',
            type: 'url',
            value: 'https://api.firecrawl.dev/v1',
            help: 'URL base de Firecrawl.',
          },
          // Firecrawl API key is encrypted at rest.
          {
            name: 'firecrawl_api_key',
            label: 'Firecrawl API key',
            type: 'password',
            placeholder: 'fc-...',
            help: 'La generás en tu cuenta de Firecrawl (ver el tutorial de arriba). Se cifra antes de guardarse.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'help',
      title: 'Documentación',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Listo para investigar', 'Al finalizar se guardarán los proveedores y podrás usar el panel de investigación en /admin/review.')}
        <ul style="margin:8px 0 0 18px">
          <li>${officialLink('https://docs.tavily.com/', 'Tavily docs')}</li>
          <li>${officialLink('https://serpapi.com/', 'SerpAPI docs')}</li>
          <li>${officialLink('https://docs.firecrawl.dev/', 'Firecrawl docs')}</li>
          <li>${officialLink('https://searxng.github.io/searxng/', 'SearxNG docs')}</li>
        </ul>
        <p style="margin-top:12px;"><a href="/admin/help/research-citations" target="_blank">Ver ayuda del panel →</a></p>
      `,
    },
  ],
};
