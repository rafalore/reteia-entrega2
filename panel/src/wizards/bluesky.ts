/**
 * bluesky.ts - Bluesky integration wizard definition
 *
 * Defines the guided setup flow for connecting a Bluesky account via an AT
 * Protocol app password. It is rendered by the wizard framework as a sequence
 * of HTML steps and stores the collected credentials in the panel.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, placeholderScreenshot, stepList
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * blueskyWizard - Guided setup configuration for connecting a Bluesky account.
 *
 * Uses an app password instead of classic OAuth, collecting the account handle,
 * generated app password, and optional PDS endpoint or JWT access token.
 */
export const blueskyWizard: Wizard = {
  id: 'bluesky',
  title: 'Conectar Bluesky',
  description: 'Publicá en perfiles de Bluesky y sincronizá métricas de interacción.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.599.915 2.55c-.643.945-.835 2.14-.502 3.448.335 1.317 1.13 2.793 2.1 4.107.967 1.31 2.193 2.6 3.336 3.454 1.15.86 2.308 1.372 3.135 1.586.835.217 1.574.134 2.018-.206.445-.34.684-.878.684-1.553 0-.674-.239-1.212-.684-1.552-.444-.34-1.183-.423-2.018-.206-.827.214-1.985.726-3.135 1.586-1.143.854-2.369 2.144-3.336 3.454-.97 1.314-1.765 2.79-2.1 4.107-.333 1.308-.141 2.503.502 3.448.646.951 1.651 1.606 3.287.745 2.752-1.942 5.711-5.881 6.798-7.995 1.087 2.114 4.046 6.053 6.798 7.995 1.636.861 2.641.206 3.287-.745.643-.945.835-2.14.502-3.448-.335-1.317-1.13-2.793-2.1-4.107-.967-1.31-2.193-2.6-3.336-3.454-1.15-.86-2.308-1.372-3.135-1.586-.835-.217-1.574-.134-2.018.206-.445.34-.684.878-.684 1.553 0 .674.239 1.212.684 1.552.444.34 1.183.423 2.018.206.827-.214 1.985-.726 3.135-1.586 1.143-.854 2.369-2.144 3.336-3.454.97-1.314 1.765-2.79 2.1-4.107.333-1.308.141-2.503-.502-3.448-.646-.951-1.651-1.606-3.287-.745-2.752 1.942-5.711 5.881-6.798 7.995z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Bluesky?',
      intro: 'Bluesky es una red social descentralizada basada en el protocolo AT que permite publicar texto, imágenes y video.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá automáticamente desde el panel en tu perfil de Bluesky.</li>
            <li>Incluí imágenes, menciones y hashtags en tus publicaciones.</li>
            <li>Gestioná múltiples cuentas sin compartir la contraseña principal.</li>
          </ul>
        `)}
        ${officialLink('https://docs.bsky.app/', 'Documentación oficial de Bluesky')}
        ${officialLink('https://docs.bsky.app/docs/get-started', 'Guía de inicio rápido')}
      `,
    },
    {
      id: 'app-password',
      title: 'Crear app password',
      intro: 'Bluesky no usa OAuth clásico. Se conecta mediante un handle y una app password de solo este uso.',
      // App passwords are scoped and revocable, avoiding the account's main password.
      render: () => `
        ${stepList([
          'Ingresá a <a href="https://bsky.app/settings/app-passwords" target="_blank">Configuración → App passwords</a> de tu cuenta de Bluesky.',
          'Hacé clic en <strong>Add App Password</strong>.',
          'Asignale un nombre descriptivo, por ejemplo <em>Mi Empresa</em>.',
          'Copiá la contraseña generada; solo se muestra una vez.',
        ])}
        ${placeholderScreenshot('Pantalla de App Passwords de Bluesky')}
        ${officialLink('https://bsky.app/settings/app-passwords', 'Ir a App Passwords de Bluesky')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales de Bluesky',
      intro: 'Completá los datos de acceso de la cuenta que querés conectar.',
      // service_endpoint supports custom PDS hosts; access_token is optional for existing sessions.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('bluesky')}
        ${infoBox('warning', 'Permisos necesarios', 'La app password debe permitir publicar entradas (createPost) y, opcionalmente, subir blobs para multimedia. No compartas la contraseña principal de la cuenta.')}
        ${renderWizardFields([
          { name: 'handle', label: 'Handle de Bluesky', placeholder: 'usuario.bsky.social', required: true, help: 'Ejemplo: miempresa.bsky.social' },
          { name: 'app_password', label: 'App password', type: 'password', required: true, help: 'La contraseña de aplicación generada en Bluesky.' },
          { name: 'service_endpoint', label: 'Endpoint del servicio (opcional)', placeholder: 'https://bsky.social', help: 'Solo cambiar si usás un PDS personalizado.' },
          { name: 'access_token', label: 'Access token JWT (opcional)', type: 'password', help: 'Si ya tenés un token de sesión de AT Protocol, pegalo aquí.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el panel pueda autenticarse y leer el perfil.',
      // Optional verification checks the handle and app password against the AT Protocol service.
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel intentará iniciar sesión con el handle y la app password, y luego consultará el perfil básico de la cuenta. Si falla, revisá que el handle y la app password sean correctos.')}
        ${infoBox('tip', 'Seguridad', 'La app password tiene acceso limitado. Si dejás de usarla, podés revocarla desde la configuración de Bluesky en cualquier momento.')}
        ${officialLink('https://docs.bsky.app/docs/advanced-guides/oauth-client', 'Guía de autenticación de Bluesky')}
      `,
    },
  ],
};
