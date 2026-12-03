/**
 * ai-writers.ts - AI writer connectors wizard configuration (CW-22)
 *
 * Configures the third-party AI writing connectors (Writesonic, Copy.ai,
 * Rytr, GrowthBar, Simplified, ParagraphAI, Anyword). Each connector is a
 * feature flag that is OFF by default; API connectors additionally store an
 * encrypted API key in app_settings. GrowthBar, ParagraphAI and Anyword have
 * no usable public API, so they run in manual mode (packaged prompt + paste
 * back) — the wizard says so explicitly instead of pretending to integrate.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * aiWritersWizard - AI writer connectors wizard definition.
 *
 * Flow: intro -> connector selection -> one config step per API connector ->
 * manual connectors explanation -> help. All flags default to OFF.
 */
export const aiWritersWizard: Wizard = {
  id: 'ai-writers',
  title: 'Configuración de escritores IA',
  description: 'Activá conectores de escritura con IA (Writesonic, Copy.ai, Rytr, GrowthBar, Simplified, ParagraphAI, Anyword) y cargá sus credenciales.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué vas a configurar?',
      intro: 'Los escritores IA generan borradores de posts que siempre entran a la cola de revisión humana (HITL): nada se publica sin aprobación.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Dos modos de conector', `
          <ul style="margin:8px 0 0 18px">
            <li><strong>API:</strong> Writesonic, Copy.ai, Rytr y Simplified tienen API pública; el panel genera el borrador directamente con tu API key (se guarda cifrada).</li>
            <li><strong>Manual:</strong> GrowthBar y ParagraphAI no exponen API pública, y la API de Anyword no está documentada públicamente. El panel te da un prompt empaquetado y vos pegás el resultado.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Todo desactivado por defecto', 'Cada conector es un flag independiente (ON/OFF). Activá solo los que tengas contratados; podés cambiarlos después desde Proveedores de contenido.')}
      `,
    },
    {
      id: 'select',
      title: 'Elegí los conectores',
      intro: 'Marcá los conectores que querés activar. Los podés editar después uno por uno.',
      fields: [
        { name: 'writesonic_enabled', label: 'Writesonic (API)', type: 'checkbox', value: false, placeholder: 'Activar Writesonic' },
        { name: 'copyai_enabled', label: 'Copy.ai (API)', type: 'checkbox', value: false, placeholder: 'Activar Copy.ai' },
        { name: 'rytr_enabled', label: 'Rytr (API)', type: 'checkbox', value: false, placeholder: 'Activar Rytr' },
        { name: 'simplified_enabled', label: 'Simplified (API)', type: 'checkbox', value: false, placeholder: 'Activar Simplified' },
        { name: 'growthbar_enabled', label: 'GrowthBar (manual)', type: 'checkbox', value: false, placeholder: 'Activar GrowthBar (modo manual)' },
        { name: 'paragraphai_enabled', label: 'ParagraphAI (manual)', type: 'checkbox', value: false, placeholder: 'Activar ParagraphAI (modo manual)' },
        { name: 'anyword_enabled', label: 'Anyword (manual)', type: 'checkbox', value: false, placeholder: 'Activar Anyword (modo manual)' },
      ],
    },
    {
      id: 'writesonic',
      title: 'Writesonic',
      intro: 'Completá solo si activaste Writesonic en el paso anterior.',
      // CW-126: embedded tutorial explains how to obtain the API key.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('writesonic')}
        ${renderWizardFields([
          {
            name: 'writesonic_api_key',
            label: 'API key de Writesonic',
            type: 'password',
            placeholder: '••••••••',
            help: 'La generás en el dashboard de Writesonic (ver el tutorial de arriba). Header X-API-KEY. Se cifra antes de guardarse en la base de datos.',
          },
          {
            name: 'writesonic_content_type',
            label: 'Content Type',
            type: 'text',
            value: 'paragraph-writer',
            help: 'Segmento del endpoint /v2/business/content/{contentType} (ej. paragraph-writer).',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'copyai',
      title: 'Copy.ai',
      intro: 'Completá solo si activaste Copy.ai en el paso anterior. Los workflows de Copy.ai son asíncronos: el panel lanza la corrida y espera el resultado.',
      // CW-126: embedded tutorial explains how to obtain the API key.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('copyai')}
        ${renderWizardFields([
          {
            name: 'copyai_api_key',
            label: 'API key de Copy.ai',
            type: 'password',
            placeholder: '••••••••',
            help: 'La generás en tu cuenta de Copy.ai (ver el tutorial de arriba). Header x-copy-ai-api-key. Se cifra antes de guardarse.',
          },
          {
            name: 'copyai_workflow_id',
            label: 'Workflow ID',
            type: 'text',
            placeholder: 'WFCG-...',
            help: 'ID del workflow publicado como API (pestaña API del workflow en Copy.ai).',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'rytr',
      title: 'Rytr',
      intro: 'Completá solo si activaste Rytr en el paso anterior. La API resuelve automáticamente idioma (español), tono y caso de uso.',
      // CW-126: embedded tutorial explains how to obtain the API key.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('rytr')}
        ${renderWizardFields([
          {
            name: 'rytr_api_key',
            label: 'API key de Rytr',
            type: 'password',
            placeholder: '••••••••',
            help: 'La copiás de tu cuenta de Rytr (ver el tutorial de arriba). Header Authentication: Bearer. La cuenta incluye hasta 10.000 caracteres gratis.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'simplified',
      title: 'Simplified',
      intro: 'Completá solo si activaste Simplified en el paso anterior.',
      // CW-126: embedded tutorial explains how to obtain the API key.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('simplified')}
        ${renderWizardFields([
          {
            name: 'simplified_api_key',
            label: 'API key de Simplified',
            type: 'password',
            placeholder: '••••••••',
            help: 'La generás en tu cuenta de Simplified (ver el tutorial de arriba). Header Authorization: Api-Key. Se cifra antes de guardarse.',
          },
          {
            name: 'simplified_template',
            label: 'Plantilla AI Writer',
            type: 'select',
            value: 'article-writer',
            options: [
              { value: 'article-writer', label: 'article-writer' },
              { value: 'blog-generator', label: 'blog-generator' },
              { value: 'freestyle', label: 'freestyle' },
            ],
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'manual',
      title: 'Conectores manuales',
      intro: 'GrowthBar, ParagraphAI y Anyword no tienen API pública usable: se usan en modo manual.',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('ai-writers-manual')}
        ${infoBox('warning', 'GrowthBar — modo manual', 'GrowthBar no expone una API pública de escritura (es extensión de Chrome / herramienta SEO). Si lo activaste, el panel te dará un prompt empaquetado para pegar en GrowthBar y volver a pegar el resultado acá.')}
        ${infoBox('warning', 'ParagraphAI — modo manual', 'ParagraphAI no ofrece API pública: es una app / teclado de escritura asistida. El conector empaqueta el prompt y guía el pegado del resultado.')}
        ${infoBox('warning', 'Anyword — modo manual', 'Anyword anuncia API (anyword.com/api) pero no publica endpoints documentados: el acceso es comercial/enterprise. El conector queda en modo manual hasta que exista documentación pública verificable.')}
      `,
    },
    {
      id: 'help',
      title: 'Documentación y próximos pasos',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Configuración lista', 'Los conectores activados quedan disponibles en Proveedores de contenido → Escritores IA, y cada borrador generado entra a la cola de revisión.')}
        <p>Guías relacionadas:</p>
        <ul style="margin:8px 0 0 18px">
          <li>${officialLink('https://writesonic.com/api', 'Documentación de la API de Writesonic')}</li>
          <li>${officialLink('https://docs.copy.ai/docs/getting-started', 'Documentación de la API de Copy.ai')}</li>
          <li>${officialLink('https://github.com/rytr-me/documentation', 'Documentación de la API de Rytr')}</li>
          <li>${officialLink('https://simplified.readme.io/reference/introduction', 'Documentación de la API de Simplified')}</li>
        </ul>
        <p style="margin-top:12px;"><a href="/admin/help/writesonic" target="_blank">Ver ayuda de escritores IA →</a></p>
      `,
    },
  ],
};
