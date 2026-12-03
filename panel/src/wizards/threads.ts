/**
 * threads.ts - Threads integration configuration wizard
 *
 * Guides administrators through connecting a Meta app to publish and manage Threads
 * content from the Reteia panel. It explains OAuth setup, required scopes, and the
 * callback endpoint, then validates the connection with a lightweight profile test.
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
 * threadsWizard - Interactive wizard for Threads API integration.
 * @returns Wizard object consumed by the wizard framework to render the Threads setup UI.
 */
export const threadsWizard: Wizard = {
  id: 'threads',
  title: 'Conectar Threads',
  description: 'Publicá hilos de texto, imágenes y video en Threads desde el panel.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 17c-2.76 0-5-2.24-5-5s2.24-5 5-5c1.3 0 2.49.5 3.38 1.32l-1.34 1.34C13.46 10.88 12.76 10.6 12 10.6c-1.88 0-3.4 1.52-3.4 3.4s1.52 3.4 3.4 3.4c.76 0 1.46-.28 2.04-.76l1.34 1.34C14.49 18.5 13.3 19 12 19z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Threads?',
      intro: 'Threads es la red conversacional de Meta ideal para publicaciones cortas, hilos y contenido multimedia.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá hilos de texto, imágenes y video desde un solo lugar.</li>
            <li>Sincronizá métricas básicas (likes, respuestas, citas, republicaciones y vistas).</li>
            <li>Centralizá la gestión de tu presencia en Threads junto a otras redes.</li>
          </ul>
        `)}
        ${officialLink('https://developers.facebook.com/docs/threads/', 'Documentación oficial de Threads')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app y configurar OAuth',
      intro: 'Threads usa OAuth a través de la plataforma de desarrolladores de Meta. Necesitás una app con el producto Threads API habilitado.',
      // Display the exact OAuth redirect URI that must be registered in the Meta app settings.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://developers.facebook.com/" target="_blank">Meta for Developers</a> y creá una nueva app.',
          'Agregá el producto <strong>Threads API</strong> a tu aplicación.',
          'En la configuración de inicio de sesión de Facebook / OAuth, agregá la redirect URI exacta de abajo.',
          'Copiá el <strong>Client ID</strong> (App ID) y el <strong>Client Secret</strong> (App Secret).',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/threads/callback`, 'Redirect URI de Threads')}
        ${placeholderScreenshot('Pantalla de configuración OAuth de la app de Threads')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Pegá los valores obtenidos en la app de Meta for Developers.',
      // Document the two OAuth scopes: read profile and publish threads content.
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('meta')}
        ${infoBox('warning', 'Scopes necesarios', 'threads_basic, threads_content_publish. threads_basic permite leer el perfil; threads_content_publish permite publicar hilos.')}
        ${renderWizardFields([
          { name: 'client_id', label: 'Client ID (App ID)', required: true, help: 'Lo copiás de Meta for Developers → tu app → Configuración básica (ver el tutorial de arriba).' },
          { name: 'client_secret', label: 'Client Secret (App Secret)', type: 'password', required: true, help: 'App Secret → botón Mostrar, en la misma pantalla de la app. Se cifra al guardarse.' },
          { name: 'access_token', label: 'Access token (si ya lo tenés)', type: 'password', help: 'Opcional: el panel lo obtiene con el flujo OAuth desde el botón Conectar.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'cw117-features',
      title: 'Cross-post a Instagram, encuestas y carruseles (CW-117)',
      intro: 'Tres módulos extra de publicación en Threads, todos apagados por defecto.',
      render: () => `
        ${infoBox('warning', 'Los tres módulos vienen apagados', `
          <ul>
            <li><strong>Cross-post a Instagram</strong>: republica cada hilo también en el feed de Instagram de la cuenta vinculada (is_feed_add). Requiere una cuenta de Instagram Business vinculada y permisos adicionales de Meta.</li>
            <li><strong>Encuestas (polls)</strong>: publicá hilos de texto con encuesta de 2 a 4 opciones. Solo se permiten en hilos de texto (sin imagen ni video).</li>
            <li><strong>Carruseles</strong>: publicá carruseles de 2 a 10 imágenes con URLs públicas usando containers CAROUSEL.</li>
          </ul>
          <p>Activálos desde <strong>Módulos → Redes sociales adicionales</strong> solo si los vas a usar.</p>
        `)}
        ${officialLink('https://developers.facebook.com/docs/threads/posts/', 'Documentación de publicación en Threads')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que la conexión con Threads funcione correctamente.',
      // Connection validation is optional; administrators may finish setup and test later.
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará obtener la información básica del perfil de Threads usando el access token. Si falla, revisá el Client ID, el Client Secret y los scopes configurados en la app de Meta.')}
        ${infoBox('tip', 'Antes de probar', 'Asegurate de que el usuario autorizador tenga una cuenta de Threads activa y vinculada a su cuenta de Instagram si es necesario.')}
        ${officialLink('https://developers.facebook.com/docs/threads/get-started/', 'Guía de introducción a Threads API')}
      `,
    },
  ],
};
