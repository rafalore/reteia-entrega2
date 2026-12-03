/**
 * twitter.ts - X / Twitter integration wizard
 *
 * Defines the guided setup flow that lets administrators connect an X / Twitter
 * application to the Reteia panel. It collects OAuth 2.0 credentials, scopes and
 * tokens, then validates the connection before the account can publish content.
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
 * twitterWizard - Guided setup for connecting X / Twitter to the panel.
 *
 * Walks the administrator through creating an X Developer app, configuring the
 * OAuth 2.0 redirect URI, supplying Client ID / Secret and bearer or refresh
 * tokens, and running a connection test.
 */
export const twitterWizard: Wizard = {
  id: 'twitter',
  title: 'Conectar X / Twitter',
  description: 'Publicá posts de texto, imágenes y contenido multimedia en X / Twitter desde el panel.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar X / Twitter?',
      intro: 'X es una de las principales redes para comunicación en tiempo real, atención al cliente y difusión de contenido.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá posts de texto, imágenes y encuestas desde el panel.</li>
            <li>Programá contenido y sincronizá métricas básicas (impresiones, interacciones).</li>
            <li>Gestioná múltiples cuentas de X sin salir de la plataforma.</li>
          </ul>
        `)}
        ${officialLink('https://developer.x.com/en/docs/authentication/oauth-2-0', 'Documentación oficial de autenticación de X')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app en X Developer Portal',
      intro: 'Necesitás un proyecto y una app en X Developer Portal para obtener Client ID y Client Secret.',
      // The redirect URI below must be registered as an OAuth 2.0 callback in the X app.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://developer.x.com/en/portal/projects-and-apps" target="_blank">X Developer Portal</a> y creá un nuevo proyecto con una app asociada.',
          'En la configuración de la app, seleccioná el tipo de autenticación OAuth 2.0 y habilitá "Read and write" como permiso de app.',
          'En la sección <strong>User authentication settings</strong>, agregá la Redirect URI exacta que aparece abajo.',
          'Copiá el <strong>Client ID</strong> y el <strong>Client Secret</strong> generados para la app.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/twitter/callback`, 'Redirect URI de OAuth 2.0')}
        ${placeholderScreenshot('Pantalla de aplicaciones de X Developer Portal')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Pegá los valores obtenidos en X Developer Portal.',
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('twitter')}
        ${infoBox('warning', 'Scopes necesarios', 'tweet.read, tweet.write, users.read, offline.access (para refrescar tokens de larga duración).')}
        ${renderWizardFields([
          { name: 'client_id', label: 'Client ID', required: true, help: 'Lo copiás de X Developer Portal → tu app → Keys and tokens (ver el paso anterior).' },
          { name: 'client_secret', label: 'Client Secret', type: 'password', required: true, help: 'En la misma sección Keys and tokens de la app. Se cifra al guardarse.' },
          { name: 'bearer_token', label: 'Bearer token (API v2, opcional)', type: 'password', help: 'Solo si vas a usar endpoints de solo lectura de la API v2.' },
          { name: 'access_token', label: 'Access token (si ya lo tenés)', type: 'password', help: 'Generado tras el flujo OAuth 2.0; el panel puede obtenerlo automáticamente.' },
          { name: 'refresh_token', label: 'Refresh token (si ya lo tenés)', type: 'password', help: 'Se usa junto con offline.access para renovar el access token.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'cw118-features',
      title: 'Paid label, edición de tuits y Owned Reads (CW-118)',
      intro: 'Tres módulos extra de lectura y edición en X, todos apagados por defecto.',
      render: () => `
        ${infoBox('warning', 'Los tres módulos vienen apagados', `
          <ul>
            <li><strong>Etiqueta de contenido pagado</strong>: detectá si un tuit fue promovido leyendo sus <code>promoted_metrics</code> (solo existen para cuentas con ads).</li>
            <li><strong>Edición de tuits</strong>: editá el texto de un tuit dentro de la primera hora desde su publicación. Requiere un plan de X que habilite la edición; X además muestra el historial de ediciones.</li>
            <li><strong>Lecturas propias (Owned Reads)</strong>: resumen de impresiones de tus tuits recientes con <code>non_public_metrics</code>.</li>
          </ul>
          <p>Activálos desde <strong>Módulos → Redes sociales adicionales</strong> solo si los vas a usar.</p>
        `)}
        ${officialLink('https://developer.x.com/en/docs/x-api', 'Documentación de X API v2')}
      `,
    },
    {
      id: 'cw121-articles',
      title: 'Artículos largos y comunidades (CW-121, opt-in)',
      intro: 'Scaffold de Articles (longform) con publicación aprobada por una persona, y posts dentro de comunidades de X.',
      render: () => `
        ${infoBox('warning', 'Requiere X Premium', 'Crear y publicar Articles (longform) es una función de suscripción de X: la valida X, no el panel. Los posts de comunidad exigen además ser miembro de la comunidad destino.')}
        ${infoBox('info', 'Qué hace', `
          <ul>
            <li><strong>Drafts de Articles:</strong> <code>createTwitterArticleDraft()</code> crea el draft en la API v2 (<code>POST /2/articles</code>).</li>
            <li><strong>Publicación con aprobación (HITL):</strong> <code>requestTwitterArticleApproval()</code> encola un ítem de revisión en la bandeja; recién al aprobarlo el panel publica (<code>POST /2/articles/:id/publish</code>).</li>
            <li><strong>Posts de comunidad:</strong> <code>postToTwitterWithMedia()</code> acepta <code>community_id</code> y <code>share_with_followers</code>.</li>
            <li>El módulo <code>twitter_articles</code> viene apagado: activalo desde Módulos → Redes.</li>
          </ul>
        `)}
        ${officialLink('https://developer.x.com/en/docs/x-api', 'Documentación de X API v2')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que la conexión con X / Twitter funcione correctamente.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará obtener la información básica de la cuenta autenticada (usuario y permisos). Si falla, revisá el Client ID, el Client Secret, la Redirect URI y los scopes habilitados en la app de X.')}
        ${infoBox('tip', 'Ambiente de prueba', 'Podés usar una cuenta personal o de prueba para validar la configuración antes de conectar la cuenta oficial.')}
        ${officialLink('https://developer.x.com/en/docs/authentication/guides/v2-oauth2-overview', 'Guía de OAuth 2.0 de X')}
      `,
    },
  ],
};
