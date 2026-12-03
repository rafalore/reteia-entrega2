/**
 * google-business.ts - Google Business Profile integration wizard definition
 *
 * Defines the guided setup flow for connecting a Google Business Profile
 * location through Google Cloud Console OAuth 2.0. The wizard is rendered by
 * the generic wizard framework and collects credentials in the panel.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, redirectUrlBox, placeholderScreenshot, stepList
} from '../wizard-framework';
import { credentialTutorialPanel } from './credential-tutorials';

/**
 * googleBusinessWizard - Guided setup configuration for connecting a Google Business Profile location.
 *
 * Collects the Google Cloud OAuth Client ID/Secret, optional location ID, and
 * tokens needed to publish updates and manage reviews for a business location.
 */
export const googleBusinessWizard: Wizard = {
  id: 'google-business',
  title: 'Conectar Google Business',
  description: 'Publicá actualizaciones y gestioná reseñas de tus ubicaciones de Google Business Profile.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.545 10.239v3.821h5.445c-.712 2.315-2.647 3.972-5.445 3.972a6.033 6.033 0 1 1 0-12.064c1.498 0 2.866.549 3.921 1.453l2.814-2.814A9.969 9.969 0 0 0 12.545 2C6.477 2 1.545 6.932 1.545 13s4.932 11 11 11 11-4.932 11-11c0-.732-.074-1.446-.214-2.136h-10.74z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Google Business?',
      intro: 'Google Business Profile mejora la visibilidad local de tu marca y centraliza la interacción con clientes.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá actualizaciones y ofertas directamente en la ficha de tu negocio.</li>
            <li>Gestioná y respondé reseñas desde el panel.</li>
            <li>Sincronizá métricas de vistas, clics y engagement de tus ubicaciones.</li>
          </ul>
        `)}
        ${officialLink('https://developers.google.com/my-business/content/overview', 'Business Profile APIs — Documentación oficial')}
      `,
    },
    {
      id: 'app',
      title: 'Crear proyecto y obtener credenciales',
      intro: 'Necesitás un proyecto en Google Cloud Console con las APIs de Google Business Profile habilitadas.',
      // The same Google Cloud project must enable OAuth and the Business Profile APIs.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://console.cloud.google.com/" target="_blank">Google Cloud Console</a> y creá un nuevo proyecto.',
          'Habilitá las TRES APIs desde el menú ≡ → APIs y servicios → Biblioteca, buscando cada nombre exacto y tocando Enable: <strong>My Business Account Management API</strong>, <strong>My Business Business Information API</strong> y <strong>Business Profile Performance API</strong>. OJO: «Google Business Profile API» ya no existe en la biblioteca.',
          'En <strong>Credenciales</strong>, creá credenciales OAuth 2.0 de tipo <strong>Web application</strong> y configurá la redirect URI exacta de abajo.',
          'Copiá el <strong>Client ID</strong> y el <strong>Client Secret</strong> generados (el secret se muestra una sola vez; si no lo guardaste, usá Add secret en la página del cliente).',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/google-business/callback`, 'Redirect URI para OAuth')}
        ${placeholderScreenshot('Pantalla de credenciales de Google Cloud Console')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Completá los datos de la app de Google Cloud y, si ya lo tenés, el token de acceso.',
      // business.manage is the single scope that grants location and review management.
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('google')}
        ${infoBox('warning', 'Scopes necesarios', 'business.manage (https://www.googleapis.com/auth/business.manage). Un solo scope cubre las tres APIs: leer y actualizar la ficha (Business Information), listar cuentas y ubicaciones (Account Management), métricas (Performance), publicaciones y reseñas. Los campos Access token y Refresh token son opcionales: el panel los obtiene solo al conectar la cuenta desde el paso Test de conexión.')}
        ${renderWizardFields([
          { name: 'account_name', label: 'Nombre de la ubicación / cuenta', placeholder: 'Ej: Sucursal Centro', required: true },
          { name: 'location_id', label: 'Location ID (si ya lo conocés)', placeholder: 'accounts/.../locations/...' },
          { name: 'client_id', label: 'Client ID', required: true },
          { name: 'client_secret', label: 'Client Secret', type: 'password', required: true },
          { name: 'access_token', label: 'Access token (si ya lo tenés)', type: 'password' },
          { name: 'refresh_token', label: 'Refresh token (si ya lo tenés)', type: 'password' },
        ], ctx.data)}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que la conexión con Google Business Profile funcione correctamente.',
      // A successful test lists available locations so the user can select the one to manage.
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará autenticarse con Google y obtener el listado de ubicaciones disponibles. Si falla, revisá el Client ID, Client Secret, el scope business.manage y la redirect URI configurada en Google Cloud Console.')}
        ${infoBox('tip', 'Ubicaciones', 'Si la autenticación es exitosa, podrás seleccionar la ubicación específica de Google Business Profile que querés vincular.')}
        ${officialLink('https://developers.google.com/my-business/content/overview', 'Guía de Google Business Profile API')}
      `,
    },
  ],
};
