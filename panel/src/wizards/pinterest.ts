/**
 * pinterest.ts - Pinterest integration wizard definition
 *
 * Defines the guided setup flow for connecting a Pinterest account through
 * the Pinterest API v5 OAuth flow. The wizard is rendered by the generic
 * wizard framework and collects app credentials and tokens in the panel.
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
 * pinterestWizard - Guided setup configuration for connecting a Pinterest account.
 *
 * Walks the user through creating a Pinterest Developers app, configuring the
 * OAuth redirect URI, and saving Client ID/Secret plus access/refresh tokens.
 */
export const pinterestWizard: Wizard = {
  id: 'pinterest',
  title: 'Conectar Pinterest',
  description: 'Publicá Pines en boards de Pinterest y sincronizá métricas de alcance e interacción.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.373 0 0 5.373 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738.098.119.112.224.083.345l-.333 1.36c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.889-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.398 2.967 7.398 6.931 0 4.136-2.607 7.464-6.227 7.464-1.216 0-2.359-.632-2.75-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Pinterest?',
      intro: 'Pinterest es un canal visual ideal para catálogos de productos, inspiración y contenido evergreen.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá Pines automáticamente en los boards que elijas.</li>
            <li>Sincronizá métricas de impresiones, clics y guardados.</li>
            <li>Conectá múltiples cuentas de anunciante y perfiles desde un solo lugar.</li>
          </ul>
        `)}
        ${officialLink('https://developers.pinterest.com/docs/getting-started/', 'Pinterest for Developers')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app y obtener credenciales',
      intro: 'Necesitás una app en Pinterest Developers para obtener Client ID y Client Secret.',
      // The redirect URI must match exactly in the Pinterest app settings.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://developers.pinterest.com/apps/" target="_blank">Pinterest Developers</a> y creá una nueva app.',
          'Completá el nombre, la descripción y el dominio de tu sitio.',
          'En la sección <strong>Redirect URIs</strong>, agregá la URL exacta de abajo.',
          'Copiá el <strong>App ID</strong> (Client ID) y el <strong>App secret</strong> (Client Secret).',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/pinterest/callback`, 'Redirect URI de OAuth')}
        ${placeholderScreenshot('Pantalla de configuración de app de Pinterest')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Pegá los valores obtenidos en la app de Pinterest.',
      // Pinterest v5 returns a refresh token to rotate short-lived access tokens.
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('pinterest')}
        ${infoBox('warning', 'Scopes necesarios', 'pins:read, pins:write, boards:read, user_accounts:read (según las acciones que vayas a realizar).')}
        ${renderWizardFields([
          { name: 'client_id', label: 'App ID (Client ID)', required: true, help: 'Lo copiás de Pinterest Developers → tu app (ver el tutorial y el paso anterior).' },
          { name: 'client_secret', label: 'App secret (Client Secret)', type: 'password', required: true, help: 'En la misma pantalla de la app de Pinterest Developers. Se cifra al guardarse.' },
          { name: 'access_token', label: 'Access token (si ya completaste el OAuth)', type: 'password', help: 'Opcional: el panel lo genera con el flujo OAuth desde el botón Conectar.' },
          { name: 'refresh_token', label: 'Refresh token (opcional)', type: 'password', help: 'Pinterest v5 devuelve un refresh token para renovar el access token.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'trends',
      title: 'Ideas de contenido con Trends API (CW-115)',
      intro: 'Buscá keywords en tendencia en Pinterest con la Trends API v5 para inspirar borradores y pines.',
      render: () => `
        ${infoBox('info', 'Cómo funciona', 'Con el módulo activo, el detalle de la cuenta muestra un botón <strong>Tendencias</strong> que consulta <code>/admin/pinterest/:id/trends</code> y lista los keywords en crecimiento con su porcentaje de crecimiento a 7, 30 y 90 días.')}
        ${infoBox('warning', 'Requisito', 'La Trends API puede pedir acceso a una cuenta de anuncios (ads) y scopes adicionales. Si devuelve 403, revisá los permisos de la app en Pinterest Developers.')}
        ${officialLink('https://developers.pinterest.com/docs/api/v5/trends/', 'Documentación de la Trends API v5')}
      `,
    },
    {
      id: 'cw123-catalogs',
      title: 'Catálogos de productos (CW-123, opt-in)',
      intro: 'Listá los feeds de catálogo de tu cuenta de anuncios y consultá el estado de procesamiento de cada uno para operar Pinterest Shopping.',
      render: () => `
        ${infoBox('info', 'Qué hace', '<code>getPinterestCatalogFeeds()</code> lista los feeds de catálogo (<code>GET /v5/catalogs/feeds</code>) y <code>getPinterestCatalogFeedStatus()</code> consulta el estado del último procesamiento de un feed (<code>GET /v5/catalogs/feeds/{id}/status</code>).')}
        ${infoBox('warning', 'Requisito', 'La Catalogs API exige una cuenta de anuncios con un catálogo de productos vinculado y los scopes de catálogo. Sin eso vas a ver 403 o una lista vacía. El módulo <code>pinterest_catalogs</code> viene apagado: activalo desde Módulos → Redes.')}
        ${officialLink('https://developers.pinterest.com/docs/api/v5/catalogs/', 'Documentación de la Catalogs API v5')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que la conexión con Pinterest funcione correctamente.',
      // Optional test fetches basic account information to validate credentials and scopes.
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará obtener la información básica de la cuenta de Pinterest. Si falla, revisá el App ID, el App secret y los scopes configurados.')}
        ${infoBox('tip', 'Sandbox y producción', 'Asegurate de que la app esté en modo correcto y que el usuario autorizado tenga acceso al perfil o cuenta de anunciante destino.')}
        ${officialLink('https://developers.pinterest.com/docs/api/v5/', 'Documentación de la Pinterest API v5')}
      `,
    },
  ],
};
