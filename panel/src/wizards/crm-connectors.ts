/**
 * crm-connectors.ts - CRM and messaging connector wizard
 *
 * Guided setup for a CRM or messaging connection: the operator picks the
 * system (HubSpot, Salesforce, Odoo, Slack, or a generic REST/webhook CRM)
 * and only the matching provider step is shown. This wizard only collects
 * and stores configuration; real OAuth/API calls are blocked until valid
 * credentials are provided.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, renderWizardFields, redirectUrlBox, stepList
} from '../wizard-framework';
import { credentialTutorialPanel } from './credential-tutorials';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * crmTypeIs - Visibility predicate for provider steps.
 *
 * Shows the step when the operator chose this provider. When no type was
 * chosen yet (wizard not started or progress from before the picker existed)
 * every provider step stays visible, matching the old flat flow.
 */
const crmTypeIs = (type: string) => (data: Record<string, any>) =>
  !data.crm_type || String(data.crm_type) === type;

export const crmConnectorsWizard: Wizard = {
  id: 'crm-connectors',
  title: 'Conectores CRM y mensajería',
  description: 'Configurá la conexión con tu CRM (HubSpot, Salesforce, Odoo u otro) y con Slack.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué vas a conectar?',
      intro: 'Este asistente guarda la configuración de conexión con tu CRM o sistema de mensajería.',
      render: () => `
        ${infoBox('info', 'Cómo funciona', `
          <ul>
            <li>Elegís el sistema que usás: HubSpot, Salesforce, Odoo, Slack u otro CRM propio.</li>
            <li>Cargás las credenciales del proveedor; se cifran antes de guardarse.</li>
            <li>Las llamadas reales a la API se habilitan cuando las credenciales son válidas.</li>
          </ul>
        `)}
        ${infoBox('tip', '¿Usás otro CRM?', 'Si tu CRM no está en la lista, elegí «Otro CRM» en el próximo paso y configurá la conexión genérica vía API REST/webhook.')}
      `,
    },
    {
      id: 'crm_type',
      title: 'Elegí tu CRM',
      intro: 'El próximo paso se adapta al sistema que elijas acá: solo vas a ver los campos de ese proveedor.',
      fields: [
        {
          name: 'crm_type',
          label: '¿Qué sistema querés conectar?',
          type: 'select',
          required: true,
          options: [
            { value: '', label: 'Elegí uno…' },
            { value: 'hubspot', label: 'HubSpot' },
            { value: 'salesforce', label: 'Salesforce' },
            { value: 'odoo', label: 'Odoo (self-hosted o Odoo.com)' },
            { value: 'slack', label: 'Slack (mensajería, no es un CRM)' },
            { value: 'custom', label: 'Otro CRM (genérico vía API REST/webhook)' },
          ],
          help: 'Si tu CRM no está en la lista, elegí «Otro CRM» y configurá la conexión genérica.',
        },
      ],
    },
    {
      id: 'hubspot',
      title: 'HubSpot',
      intro: 'Configurá la conexión con HubSpot para sincronizar contactos y actividades.',
      skippable: true,
      when: crmTypeIs('hubspot'),
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Creá una app privada en <a href="https://developers.hubspot.com/" target="_blank">HubSpot Developers</a>.',
          'Copiá el Client ID y Client Secret.',
          'Agregá la redirect URL exacta que aparece abajo.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/integrations/hubspot/oauth/callback`, 'HubSpot OAuth')}
        ${credentialTutorialPanel('hubspot')}
        ${renderWizardFields([
          { name: 'hubspot_name', label: 'Nombre identificatorio', value: ctx.data.hubspot_name || 'HubSpot principal' },
          { name: 'hubspot_client_id', label: 'Client ID', help: 'De tu app privada en HubSpot Developers (ver tutorial de arriba).' },
          { name: 'hubspot_client_secret', label: 'Client Secret', type: 'password', help: 'En la misma pantalla de la app de HubSpot. Se cifra al guardarse.' },
          { name: 'hubspot_redirect_uri', label: 'Redirect URI', value: ctx.data.hubspot_redirect_uri || `${ctx.panelUrl}/admin/integrations/hubspot/oauth/callback` },
          { name: 'hubspot_scopes', label: 'Scopes', value: ctx.data.hubspot_scopes || 'oauth crm.objects.contacts.read crm.objects.contacts.write' },
        ], ctx.data)}
      `,
    },
    {
      id: 'salesforce',
      title: 'Salesforce',
      intro: 'Configurá la conexión con Salesforce para sincronizar leads y oportunidades.',
      skippable: true,
      when: crmTypeIs('salesforce'),
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Creá una Connected App en <a href="https://developer.salesforce.com/" target="_blank">Salesforce Developers</a>.',
          'Habilitá OAuth y seleccioná los scopes necesarios.',
          'Agregá la redirect URL exacta que aparece abajo.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/integrations/salesforce/oauth/callback`, 'Salesforce OAuth')}
        ${credentialTutorialPanel('salesforce')}
        ${renderWizardFields([
          { name: 'salesforce_name', label: 'Nombre identificatorio', value: ctx.data.salesforce_name || 'Salesforce principal' },
          { name: 'salesforce_client_id', label: 'Client ID', help: 'Consumer Key de tu Connected App en Salesforce (ver tutorial de arriba).' },
          { name: 'salesforce_client_secret', label: 'Client Secret', type: 'password', help: 'Consumer Secret de la misma Connected App. Se cifra al guardarse.' },
          { name: 'salesforce_login_url', label: 'Login URL', value: ctx.data.salesforce_login_url || 'https://login.salesforce.com' },
          { name: 'salesforce_instance_url', label: 'Instance URL', help: 'La ves en la barra de direcciones al entrar a Salesforce (p. ej. https://miempresa.salesforce.com).' },
          { name: 'salesforce_username', label: 'Usuario', help: 'Tu usuario de Salesforce.' },
          { name: 'salesforce_redirect_uri', label: 'Redirect URI', value: ctx.data.salesforce_redirect_uri || `${ctx.panelUrl}/admin/integrations/salesforce/oauth/callback` },
          { name: 'salesforce_scopes', label: 'Scopes', value: ctx.data.salesforce_scopes || 'api refresh_token' },
        ], ctx.data)}
      `,
    },
    {
      id: 'odoo',
      title: 'Odoo',
      intro: 'Configurá la conexión con tu instancia de Odoo (self-hosted o Odoo.com).',
      skippable: true,
      when: crmTypeIs('odoo'),
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Entrá a Odoo con tu usuario y activá el modo desarrollador (Ajustes → Activar modo desarrollador).',
          'Andá a tu perfil (esquina superior derecha) → Preferencias → Cuenta → Developer/API Key y generá una API key.',
          'Copiá la key y pegala abajo, junto con la URL de tu instancia y la base de datos.',
        ])}
        ${renderWizardFields([
          { name: 'odoo_name', label: 'Nombre identificatorio', value: ctx.data.odoo_name || 'Odoo principal' },
          { name: 'odoo_url', label: 'URL de la instancia', type: 'url', placeholder: 'https://odoo.tuempresa.com', help: 'Ej: https://odoo.tuempresa.com — es la misma URL donde entrás a Odoo.' },
          { name: 'odoo_database', label: 'Base de datos', help: 'La ves en la pantalla de login de Odoo o en Ajustes → General → base de datos activa.' },
          { name: 'odoo_username', label: 'Usuario', help: 'Tu usuario de Odoo (el mismo con el que entrás).' },
          { name: 'odoo_api_key', label: 'API key', type: 'password', help: 'En Odoo: con tu usuario → Preferencias → Cuenta → Developer/API Key (necesitás activar el modo desarrollador). Se cifra al guardarse.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'slack',
      title: 'Slack',
      intro: 'Configurá la conexión con un workspace de Slack para notificaciones y mensajería.',
      skippable: true,
      when: crmTypeIs('slack'),
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Creá una app en <a href="https://api.slack.com/apps" target="_blank">Slack API</a>.',
          'Configurá OAuth & Permissions y copiá el Client ID y Secret.',
          'Agregá la redirect URL exacta que aparece abajo.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/integrations/slack/oauth/callback`, 'Slack OAuth')}
        ${infoBox('warning', 'Diferencia con notificaciones', 'Esta conexión es independiente de la configuración de notificaciones Slack en /admin/settings/slack.')}
        ${renderWizardFields([
          { name: 'slack_name', label: 'Nombre identificatorio', value: ctx.data.slack_name || 'Slack principal' },
          { name: 'slack_app_id', label: 'App ID', help: 'api.slack.com → tu app → Basic Information.' },
          { name: 'slack_client_id', label: 'Client ID', help: 'api.slack.com → tu app → OAuth & Permissions.' },
          { name: 'slack_client_secret', label: 'Client Secret', type: 'password', help: 'En la misma sección OAuth & Permissions. Se cifra al guardarse.' },
          { name: 'slack_signing_secret', label: 'Signing Secret', type: 'password', help: 'Basic Information → App Credentials → Signing Secret. Se cifra al guardarse.' },
          { name: 'slack_team_id', label: 'Team ID', help: 'Lo ves en la URL del workspace (p. ej. https://app.slack.com/client/T0123ABC — la parte T…).' },
          { name: 'slack_team_name', label: 'Nombre del workspace' },
          { name: 'slack_channel_id', label: 'Channel ID', help: 'Clic derecho en el canal → Copiar ID (necesitás Developer Mode activado en Slack).' },
          { name: 'slack_redirect_uri', label: 'Redirect URI', value: ctx.data.slack_redirect_uri || `${ctx.panelUrl}/admin/integrations/slack/oauth/callback` },
          { name: 'slack_scopes', label: 'Scopes', value: ctx.data.slack_scopes || 'chat:write,channels:read,team:read' },
        ], ctx.data)}
      `,
    },
    {
      id: 'customcrm',
      title: 'Otro CRM (conexión genérica)',
      intro: 'Guardá los datos de conexión de tu CRM propio vía API REST o webhook.',
      skippable: true,
      when: crmTypeIs('custom'),
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Ficha genérica', 'Esta es una ficha genérica: el equipo de desarrollo mapea los campos de tu CRM concreto sobre esta configuración. Cargá acá los datos de conexión que te dé tu proveedor.')}
        ${serviceTutorialPanel('crm-generic')}
        ${renderWizardFields([
          { name: 'customcrm_name', label: 'Nombre identificatorio', value: ctx.data.customcrm_name || 'CRM principal' },
          { name: 'customcrm_endpoint', label: 'URL base de la API', type: 'url', placeholder: 'https://api.tucrm.com/v1', help: 'La URL base desde donde tu CRM expone su API REST.' },
          {
            name: 'customcrm_auth_type',
            label: 'Tipo de autenticación',
            type: 'select',
            value: ctx.data.customcrm_auth_type || 'apikey',
            options: [
              { value: 'apikey', label: 'API key' },
              { value: 'bearer', label: 'Bearer token' },
              { value: 'basic', label: 'Usuario y contraseña (Basic)' },
              { value: 'none', label: 'Sin autenticación' },
            ],
            help: 'El método que pide tu proveedor para autenticar las llamadas.',
          },
          { name: 'customcrm_api_key', label: 'API key / token', type: 'password', help: 'La API key o token que te dé tu proveedor, según el tipo de autenticación elegido arriba. Se cifra al guardarse.' },
          { name: 'customcrm_extra_headers', label: 'Headers extra (opcional)', type: 'textarea', rows: 4, help: 'Formato Clave: Valor, uno por línea.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'summary',
      title: 'Resumen',
      intro: 'Revisá los datos guardados. Podés editarlos después volviendo a este asistente.',
      render: () => `
        ${infoBox('success', 'Próximos pasos', `
          <ul>
            <li>Completá las credenciales del conector que elegiste.</li>
            <li>Guardá la conexión y usá el botón <strong>Test</strong> para verificar el modo esqueleto.</li>
            <li>Cuando estén listas las credenciales reales, se habilitarán las llamadas a la API.</li>
            <li>¿Cambiaste de CRM? Volvé al paso «Elegí tu CRM» y elegí otro sistema.</li>
          </ul>
        `)}
      `,
    },
  ],
};
