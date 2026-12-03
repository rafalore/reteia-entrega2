/**
 * instagram.ts - Instagram Graph API integration wizard
 *
 * Defines the guided setup flow for linking an Instagram professional account
 * to the Reteia panel via Meta's Graph API. It captures app credentials,
 * required scopes and the Instagram account id used for publishing.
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
 * instagramWizard - Guided setup for connecting Instagram to the panel.
 *
 * Helps administrators create a Facebook Developers app, add the Instagram
 * Graph API product, configure the redirect URI and enter the App ID, App
 * Secret, access token and Instagram account id.
 */
export const instagramWizard: Wizard = {
  id: 'instagram',
  title: 'Conectar Instagram',
  description: 'Publicá fotos, reels y stories en cuentas profesionales de Instagram desde el panel.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Instagram?',
      intro: 'Instagram es clave para contenido visual, reels y engagement de marca.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá automáticamente publicaciones, reels y stories en cuentas profesionales.</li>
            <li>Sincronizá métricas de alcance, interacciones e impresiones.</li>
            <li>Gestioná múltiples cuentas de Instagram desde un solo lugar.</li>
          </ul>
        `)}
        ${officialLink('https://developers.facebook.com/docs/instagram-platform', 'Documentación oficial de Instagram Platform')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app y obtener credenciales',
      intro: 'Instagram se conecta a través de la plataforma de Meta. Necesitás una app de Facebook Developers y una cuenta de Instagram profesional.',
      // The redirect URI below must be configured as the OAuth callback in Facebook Developers.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://developers.facebook.com/apps" target="_blank">Facebook Developers</a> y creá una nueva app de tipo <strong>Negocios</strong>.',
          'Agregá el producto <strong>Instagram Graph API</strong> (y <strong>Facebook Login</strong> si es necesario).',
          'Configurá la Redirect URI exacta de abajo en la sección <strong>Configuración > Básica</strong> o <strong>Facebook Login > Configuración</strong>.',
          'Convertí la cuenta de Instagram a <strong>Profesional</strong> (empresa o creador) y vinculala a una página de Facebook.',
          'Copiá el <strong>App ID</strong> y el <strong>App Secret</strong> de la app.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/instagram/callback`, 'Redirect URI de Instagram')}
        ${placeholderScreenshot('Pantalla de creación de app en Facebook Developers')}
        ${officialLink('https://developers.facebook.com/docs/instagram-platform/getting-started', 'Guía de inicio de Instagram Graph API')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Pegá los valores obtenidos en Facebook Developers.',
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('meta')}
        ${infoBox('warning', 'Scopes necesarios', 'instagram_basic, instagram_content_publish, instagram_manage_insights, pages_read_engagement. Según el caso también instagram_manage_comments o pages_show_list.')}
        ${renderWizardFields([
          { name: 'client_id', label: 'App ID (Client ID)', required: true, help: 'Lo copiás de Meta for Developers → tu app → Configuración básica (ver el tutorial de arriba).' },
          { name: 'client_secret', label: 'App Secret (Client Secret)', type: 'password', required: true, help: 'App Secret → botón Mostrar, en la misma pantalla de la app. Se cifra al guardarse.' },
          { name: 'access_token', label: 'Access token de larga duración (si ya lo tenés)', type: 'password', help: 'Opcional: el panel lo obtiene con el flujo OAuth desde el botón Conectar.' },
          { name: 'instagram_account_id', label: 'ID de cuenta de Instagram', help: 'El identificador numérico de la cuenta profesional. Se puede obtener desde el Graph API Explorer.', required: true },
        ], ctx.data)}
      `,
    },
    {
      id: 'cw124-login',
      title: 'Login de Instagram (CW-124, opt-in)',
      intro: 'Flujo alternativo a Facebook Login: la Instagram API con Instagram Login, sin depender de la página de Facebook vinculada.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Qué hace', `
          <ul>
            <li><code>getInstagramLoginAuthUrl()</code> arma la URL de autorización en <code>instagram.com/oauth/authorize</code> con los scopes <code>instagram_business_basic</code> y <code>instagram_business_content_publish</code>.</li>
            <li><code>exchangeInstagramLoginCode()</code> cambia el código por un token corto (~1 h) en <code>api.instagram.com/oauth/access_token</code> y <code>exchangeInstagramLoginLongLivedToken()</code> lo cambia por uno de larga duración (~60 días) en <code>graph.instagram.com</code>.</li>
            <li><code>detectInstagramAuthFlow()</code> detecta por cuenta si se conectó con este flujo o con Facebook Login y sugiere la migración cuando corresponde.</li>
          </ul>
        `)}
        ${infoBox('warning', 'Requisitos', 'Necesitás una app con Instagram Login habilitado en Meta Developers y credenciales propias (<code>INSTAGRAM_LOGIN_APP_ID</code>/<code>INSTAGRAM_LOGIN_APP_SECRET</code>), separadas de las de Facebook Login. La cuenta sigue siendo profesional; el Graph API clásico requiere además que esté vinculada a una página. El módulo <code>instagram_login</code> viene apagado: activalo desde Módulos → Redes.')}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/instagram/login-callback`, 'Redirect URI de Instagram Login')}
        ${officialLink('https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login', 'Instagram API with Instagram Login')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que la conexión con Instagram Graph API funcione correctamente.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará consultar la información básica de la cuenta profesional mediante el Graph API. Si falla, revisá el App ID, App Secret, el access token y los scopes asignados.')}
        ${infoBox('tip', 'Cuenta profesional requerida', 'La cuenta de Instagram debe ser de tipo Empresa o Creador y estar vinculada a una página de Facebook administrada por la app.')}
        ${officialLink('https://developers.facebook.com/tools/explorer/', 'Graph API Explorer')}
      `,
    },
    {
      id: 'cw113',
      title: 'Alt text y video resumible (CW-113)',
      intro: 'Opcionales: texto alternativo de accesibilidad en fotos y publicación de videos REELS por URL pública o subida resumible.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Alt text de accesibilidad', `
          <ul>
            <li>Con el módulo <code>instagram_alt_text</code> activo (Módulos → Redes), el campo <code>alt_text</code> del borrador se agrega a las fotos publicadas en Instagram (máx. 500 caracteres).</li>
            <li>Cargá el texto alternativo en el borrador con el campo <code>alt_text</code> (o <code>image_alt</code>); viene apagado por defecto.</li>
          </ul>
        `)}
        ${infoBox('info', 'Video REELS y subida resumible', `
          <ul>
            <li>Con el módulo <code>instagram_resumable_video</code> activo, los videos se publican como REELS: por URL pública (<code>video_url</code>) o, si el archivo existe localmente en <code>public/</code>, con la Resumable Upload API en chunks de 8 MB.</li>
            <li>El panel crea el container, espera el procesamiento (<code>status_code: FINISHED</code>) y publica con <code>media_publish</code>. En videos REELS el alt_text no aplica y se omite.</li>
            <li>Requisitos: cuenta profesional, scope <code>instagram_content_publish</code> y videos en formato soportado por REELS.</li>
          </ul>
        `)}
        ${officialLink('https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media', 'Referencia: media containers')}
        ${officialLink('https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media_publish', 'Referencia: media_publish')}
      `,
    },
  ],
};
