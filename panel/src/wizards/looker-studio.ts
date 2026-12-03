/**
 * wizards/looker-studio.ts - Looker Studio onboarding wizard
 *
 * Guides users through the functional OAuth configuration of a Google Looker
 * Studio connection during the analytics onboarding flow. Secrets collected
 * here are encrypted before storage and the OAuth handshake is completed from
 * the Looker Studio integration screen.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields, stepList, redirectUrlBox } from '../wizard-framework';
import { credentialTutorialPanel } from './credential-tutorials';

/**
 * lookerStudioWizard - Analytics onboarding step for Looker Studio.
 */
export const lookerStudioWizard: Wizard = {
  id: 'looker-studio',
  title: 'Conectar Looker Studio',
  description: 'Vinculá dashboards de Google Looker Studio con los reportes de analytics de Reteia.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué vas a configurar?',
      intro: 'Looker Studio permite mostrar dashboards personalizados dentro de los reportes de Reteia.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Requisitos previos', stepList([
          'Tener un proyecto en Google Cloud Console.',
          'Habilitar la API de Looker Studio (Data Studio).',
          'Crear credenciales OAuth 2.0 y agregar la URI de redirección autorizada.',
          'Contar con el ID del reporte de Looker Studio.',
        ]))}
        <p style="margin-top:12px">${officialLink('https://developers.google.com/looker-studio/integrate/api', 'Documentación oficial de Looker Studio API')}</p>
      `,
    },
    {
      id: 'project',
      title: 'Proyecto de Google Cloud',
      intro: 'Identificá el proyecto de Google Cloud donde están las credenciales OAuth.',
      fields: [
        {
          name: 'looker_project_id',
          label: 'Google Cloud Project ID',
          type: 'text',
          required: true,
          placeholder: 'mi-proyecto-123456',
          help: 'Se encuentra en el selector de proyectos de Google Cloud Console.',
        },
      ],
    },
    {
      id: 'oauth',
      title: 'Credenciales OAuth',
      intro: 'Ingresá el Client ID y Client Secret. Se cifrarán antes de guardarse.',
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('google')}
        ${renderWizardFields([
          {
            name: 'looker_client_id',
            label: 'OAuth Client ID',
            type: 'text',
            placeholder: '123456789-...apps.googleusercontent.com',
            help: 'Lo copiás de Google Cloud Console → APIs y servicios → Credenciales (ver el tutorial de arriba).',
          },
          {
            name: 'looker_client_secret',
            label: 'OAuth Client Secret',
            type: 'password',
            placeholder: '••••••••',
            help: 'Client secret de la misma credencial OAuth. Se cifra antes de guardarse.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'report',
      title: 'Reporte de Looker Studio',
      intro: 'Vinculá el reporte que querés mostrar en los reportes de Reteia.',
      fields: [
        {
          name: 'looker_report_id',
          label: 'Report ID o URL',
          type: 'text',
          placeholder: 'https://lookerstudio.google.com/reporting/...',
          help: 'El ID está en la URL del reporte: lookerstudio.google.com/reporting/<ID>.',
        },
        {
          name: 'looker_embed_url',
          label: 'URL de embed (opcional)',
          type: 'url',
          placeholder: 'https://lookerstudio.google.com/embed/reporting/...',
        },
      ],
    },
    {
      id: 'redirect',
      title: 'URI de redirección',
      intro: 'Copiá esta URI exacta en la consola de Google Cloud como autorizada.',
      render: (ctx: WizardStepContext) => `
        ${redirectUrlBox(`${ctx.panelUrl}/admin/integrations/looker-studio/callback`, 'Redirect URI autorizada')}
        ${infoBox('tip', 'Pantalla de consentimiento', 'Asegurate de que la API de Looker Studio (Data Studio) esté habilitada y de que el usuario que autorice tenga acceso al reporte.')}
      `,
    },
    {
      id: 'help',
      title: 'Documentación',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Configuración guardada', 'La conexión se creará como borrador. Hacé clic en el botón de abajo para ir a la integración, luego usá "Conectar con Google" para completar el OAuth.')}
        <p style="margin-top:12px"><a href="/admin/help/looker-studio" target="_blank">Ver guía de Looker Studio →</a></p>
      `,
    },
    {
      id: 'connect',
      title: 'Conectar con Google',
      intro: 'Finalizá el asistente y completá el OAuth desde la pantalla de integración.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Último paso', 'Después de guardar el asistente, abrí la conexión en <strong>Administrar → Looker Studio</strong> y hacé clic en <strong>Conectar con Google</strong>.')}
        <p style="margin-top:16px"><a href="/admin/integrations/looker-studio" class="button">Ir a Looker Studio →</a></p>
      `,
    },
  ],
};
