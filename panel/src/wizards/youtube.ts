/**
 * youtube.ts - YouTube integration wizard definition
 *
 * Defines the guided setup flow for connecting a YouTube channel through the
 * YouTube Data API v3 and Google OAuth 2.0. The wizard is rendered by the
 * generic wizard framework and stores Google Cloud credentials in the panel.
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
 * youtubeWizard - Guided setup configuration for connecting a YouTube channel.
 *
 * Guides the user through enabling the YouTube Data API v3 in Google Cloud
 * Console, creating OAuth 2.0 web credentials, and saving tokens for upload.
 */
export const youtubeWizard: Wizard = {
  id: 'youtube',
  title: 'Conectar YouTube',
  description: 'Publicá videos en canales de YouTube y accedé a métricas de audiencia desde el panel.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar YouTube?',
      intro: 'YouTube es la plataforma líder de video y un canal clave para estrategias de contenido, educación y branding.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá videos y shorts en uno o varios canales desde el panel.</li>
            <li>Sincronizá métricas básicas como vistas, likes y comentarios.</li>
            <li>Gestioná múltiples canales sin salir de la plataforma.</li>
          </ul>
        `)}
        ${officialLink('https://developers.google.com/youtube/v3/getting-started', 'YouTube Data API v3')}
      `,
    },
    {
      id: 'app',
      title: 'Crear proyecto y app en Google Cloud',
      intro: 'YouTube usa OAuth 2.0 de Google. Necesitás un proyecto en Google Cloud Console con YouTube Data API v3 habilitada.',
      // The Google Cloud Console must authorize this exact redirect URI for the OAuth flow.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://console.cloud.google.com/" target="_blank">Google Cloud Console</a> y creá un proyecto.',
          'Habilitá la API <strong>YouTube Data API v3</strong> en Biblioteca de APIs.',
          'En <strong>APIs y servicios &gt; Credenciales</strong>, creá una credencial <strong>OAuth 2.0 &gt; ID de cliente de aplicación web</strong>.',
          'Agregá la redirect URI exacta de abajo en Orígenes autorizados de redirección.',
          'Copiá el <strong>Client ID</strong> y el <strong>Client Secret</strong>.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/youtube/callback`, 'OAuth 2.0 Redirect URI')}
        ${placeholderScreenshot('Pantalla de credenciales OAuth 2.0 de Google Cloud')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Pegá los valores obtenidos en Google Cloud Console y seleccioná los permisos necesarios.',
      // Tokens are optional here when the OAuth handshake will be performed separately.
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('google')}
        ${infoBox('warning', 'Scopes necesarios', 'youtube.readonly, youtube.upload, youtube, youtube.force-ssl (según las acciones que vayas a realizar).')}
        ${renderWizardFields([
          { name: 'client_id', label: 'Client ID', required: true, help: 'Lo copiás de Google Cloud Console → APIs y servicios → Credenciales (ver el tutorial de arriba).' },
          { name: 'client_secret', label: 'Client Secret', type: 'password', required: true, help: 'Misma pantalla de credenciales OAuth, columna Client secret. Se cifra al guardarse.' },
          { name: 'access_token', label: 'Access token (si ya lo tenés)', type: 'password', help: 'Opcional: el panel lo obtiene con el flujo OAuth desde el botón Conectar.' },
          { name: 'refresh_token', label: 'Refresh token (si ya lo tenés)', type: 'password', help: 'Opcional: se genera junto con el access token en el flujo OAuth.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el panel pueda conectarse al canal de YouTube.',
      // Google access tokens expire after one hour; a refresh token is required for long-term sync.
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará consultar la información básica del canal con el access token. Si falla, revisá el Client ID, Client Secret, la redirect URI y que los scopes estén habilitados.')}
        ${infoBox('tip', 'Consideraciones', 'El access token de Google expira tras 1 hora; asegurate de contar con refresh token para mantener la cuenta activa.')}
        ${officialLink('https://developers.google.com/identity/protocols/oauth2/web-server', 'Guía OAuth 2.0 para servidor web de Google')}
      `,
    },
    {
      id: 'avanzadas',
      title: 'Opciones avanzadas',
      intro: 'Etiqueta de contenido generado por IA y control de cuota diaria de la API.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Etiqueta de contenido sintético', 'Si publicás videos creados con IA, activá el módulo "Etiqueta de contenido sintético en YouTube" desde Módulos. El panel enviará el flag containsSyntheticMedia en cada subida. Viene apagado por defecto.')}
        ${infoBox('info', 'Cuota diaria de la API', 'Cada subida consume 1600 unidades de cuota (videos.insert). El panel cuenta el uso del día, te avisa en el registro al 80% y bloquea subidas si no alcanza el tope. Configuralo con la variable de entorno YOUTUBE_DAILY_QUOTA_LIMIT (default 10000).')}
        ${infoBox('tip', 'Analytics de varios videos', 'En el detalle de la cuenta podés consultar métricas de hasta 200 videos juntos: ingresá las IDs separadas por coma en el campo Video ID.')}
      `,
    },
  ],
};
