/**
 * tiktok.ts - TikTok integration configuration wizard
 *
 * Guides administrators through registering a TikTok for Developers app, requesting
 * the required OAuth scopes, and connecting the account to the Reteia panel. It
 * highlights that video publishing scopes require TikTok app review before use.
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
 * tiktokWizard - Interactive wizard for TikTok Login Kit and publishing API integration.
 * @returns Wizard object consumed by the wizard framework to render the TikTok setup UI.
 */
export const tiktokWizard: Wizard = {
  id: 'tiktok',
  title: 'Conectar TikTok',
  description: 'Publicá videos, imágenes y gestioná tu presencia en TikTok desde el panel.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52V6.74a4.94 4.94 0 0 1-1.04-.05z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar TikTok?',
      intro: 'TikTok es una de las redes de mayor alcance orgánico y engagement para contenido en video.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Programá y publicá videos e imágenes en TikTok desde el panel.</li>
            <li>Consultá métricas básicas de rendimiento en un solo lugar.</li>
            <li>Gestioná múltiples cuentas y equipos de forma centralizada.</li>
          </ul>
        `)}
        ${officialLink('https://developers.tiktok.com/', 'TikTok for Developers')}
        ${officialLink('https://developers.tiktok.com/doc/login-kit-web-login', 'TikTok Login Kit')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app y obtener credenciales',
      intro: 'Necesitás una app registrada en TikTok for Developers para obtener Client ID y Client Secret.',
      // Display the exact OAuth redirect URI that must be registered in the TikTok app settings.
      // Publishing scopes require TikTok app review; read-only scopes usually work before approval.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://developers.tiktok.com/" target="_blank">TikTok for Developers</a> y creá una nueva app.',
          'En la configuración de la app, agregá la redirect URI exacta que aparece abajo.',
          'Solicitá los productos que necesites (Login Kit y, para publicar, TikTok API for Business).',
          'Copiá el <strong>Client ID</strong> y el <strong>Client Secret</strong> generados.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/tiktok/callback`, 'Redirect URI para OAuth')}
        ${placeholderScreenshot('Pantalla de configuración de app en TikTok for Developers')}
        ${infoBox('warning', 'App review', 'Para publicar videos desde la API, la app debe pasar el proceso de app review de TikTok. El inicio de sesión y la lectura de perfil suelen funcionar antes de la aprobación.')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Pegá los valores obtenidos en TikTok for Developers.',
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('tiktok')}
        ${infoBox('warning', 'Scopes necesarios', 'user.info.basic, user.info.profile, video.list, video.upload, video.publish (los últimos requieren app review aprobada).')}
        ${renderWizardFields([
          { name: 'client_id', label: 'Client ID', required: true, help: 'Lo copiás de TikTok for Developers → tu app → Basic Information (ver el tutorial y el paso anterior).' },
          { name: 'client_secret', label: 'Client Secret', type: 'password', required: true, help: 'En la misma pantalla de la app, columna Client Secret. Se cifra al guardarse.' },
          { name: 'access_token', label: 'Access token (si ya lo tenés)', type: 'password', help: 'Opcional: el panel lo obtiene con el flujo OAuth desde el botón Conectar.' },
          // Pre-fill with read-only scopes; publishing scopes must be added after TikTok app review.
          { name: 'scopes', label: 'Scopes solicitados', value: ctx.data.scopes || 'user.info.basic,user.info.profile,video.list', help: 'Separá los scopes con comas.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'v2',
      title: 'Content Posting API v2',
      intro: 'La publicación usa la Content Posting API v2: videos por URL pública o subida directa, fotos en PHOTO_MODE y consulta de estado del post.',
      render: () => `
        ${infoBox('info', 'Qué soporta', `
          <ul>
            <li><strong>Videos:</strong> DIRECT_POST publica al terminar la subida, sin llamadas extra (PULL_FROM_URL o FILE_UPLOAD).</li>
            <li><strong>Fotos:</strong> carruseles en PHOTO_MODE con URLs públicas (campo <code>tiktok_photos</code> del borrador).</li>
            <li><strong>Estado:</strong> el publish_id devuelto se puede consultar con <code>/post/publish/status/fetch/</code>; la programación horaria la maneja la cola del panel.</li>
            <li><strong>Bandeja de revisión:</strong> con el módulo <code>tiktok_draft_inbox</code> activo, un borrador que no se pueda publicar queda en la bandeja para publicarlo a mano.</li>
          </ul>
        `)}
        ${infoBox('warning', 'Aprobación de la app', 'Los errores de scope video.publish significan que la app todavía no fue aprobada: completá el app review en TikTok for Developers.')}
        ${officialLink('https://developers.tiktok.com/doc/content-posting-api-reference-video-publish/', 'Referencia: publicación de video v2')}
        ${officialLink('https://developers.tiktok.com/doc/content-posting-api-reference-photo-publish/', 'Referencia: publicación de fotos v2')}
      `,
    },
    {
      id: 'cw120-shop',
      title: 'TikTok Shop (CW-120, opt-in)',
      intro: 'Scaffold de la Partner API de TikTok Shop: lectura de productos, pedidos y fulfillment, y cambios de estado de pedido con aprobación humana (HITL).',
      render: () => `
        ${infoBox('warning', 'Requiere ser Partner', 'La Partner API de TikTok Shop solo está disponible para sellers/partners aprobados por TikTok, con app_key y app_secret propios (variables TIKTOK_SHOP_APP_KEY / TIKTOK_SHOP_APP_SECRET). Sin aprobación Partner, este módulo no puede usarse en producción.')}
        ${infoBox('info', 'Qué hace', `
          <ul>
            <li><strong>Lectura:</strong> productos, pedidos y fulfillment con firma V2 (headers <code>x-tts-app-key</code>, <code>x-tts-timestamp</code>, <code>x-tts-signature</code>).</li>
            <li><strong>Escritura (HITL):</strong> un cambio de estado de pedido solo encola un ítem de revisión en la bandeja; la API se llama recién cuando una persona lo aprueba.</li>
            <li>El módulo <code>tiktok_shop</code> viene apagado: activalo desde Módulos → Redes.</li>
          </ul>
        `)}
        ${officialLink('https://partner.tiktokshop.com/', 'TikTok Shop Partner Center')}
        ${officialLink('https://partner.tiktokshop.com/docv2/docs/10000001', 'Documentación Partner API')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que la conexión con TikTok funcione correctamente.',
      // Connection validation is optional; administrators may finish setup and test later.
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará obtener la información básica de la cuenta usando el Client ID, Client Secret y el token. Si falla, revisá las credenciales, la redirect URI y los scopes habilitados en la app.')}
        ${infoBox('tip', 'Publicación de video', 'Si el test de lectura funciona pero la publicación falla, verificá que la app haya sido aprobada por TikTok para los scopes de video.')}
        ${officialLink('https://developers.tiktok.com/doc/login-kit-manage-user-access-tokens', 'Gestión de access tokens')}
      `,
    },
  ],
};
