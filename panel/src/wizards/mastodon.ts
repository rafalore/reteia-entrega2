/**
 * mastodon.ts - Mastodon integration wizard definition
 *
 * Defines the guided setup flow that walks a user through registering an OAuth
 * application on their chosen Mastodon instance and saving the credentials in
 * the Reteia panel. The wizard is consumed by the generic wizard framework and
 * rendered as a sequence of HTML steps.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, redirectUrlBox, placeholderScreenshot, stepList
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * mastodonWizard - Guided setup configuration for connecting a Mastodon account.
 *
 * Describes the steps, UI copy, form fields, and official links needed to
 * obtain an OAuth Client ID/Secret and access token from a Mastodon instance.
 */
export const mastodonWizard: Wizard = {
  id: 'mastodon',
  title: 'Conectar Mastodon',
  description: 'Publicá toots con texto e imágenes en cualquier instancia de Mastodon federada.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11.19 1.5C8.23 1.59 5.42 1.96 3.69 2.79c0 0-3.69 1.65-3.69 7.28 0 6.46.01 8.73.02 9.4.1 1.72 1.91 2.74 3.25 3.16 1.55.5 3.34.58 4.93.48 2.25-.14 3.61-.92 3.61-.92l-.08-1.78s-1.66.52-3.52.45c-1.85-.06-3.8-.2-4.1-2.47-.03-.2-.04-.42-.04-.65 0 0 1.82.44 4.12.55 1.41.07 2.73-.09 4.07-.27 2.59-.35 4.85-2.15 5.13-3.8.09-.53.14-1.53.14-1.53.01-3.46-.73-7.6-4.92-8.19-.86-.12-1.69-.18-2.49-.18zM8.63 6.91c1.3 0 2.35.54 2.35 1.91v5.22l-1.04-.22V9.28c0-.77-.56-1.13-1.31-1.13-.74 0-1.31.36-1.31 1.13v4.54l-1.04.22V8.82c0-1.37 1.05-1.91 2.35-1.91zm6.74 0c1.3 0 2.35.54 2.35 1.91v5l-1.04-.22V9.28c0-.77-.56-1.13-1.31-1.13-.74 0-1.31.36-1.31 1.13v4.54l-1.04.22V8.82c0-1.37 1.05-1.91 2.35-1.91z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Mastodon?',
      intro: 'Mastodon es una red social federada, descentralizada y de código abierto, ideal para comunidades técnicas, nichos profesionales y comunicación sin intermediarios algorítmicos.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá toots con texto e imágenes en una o varias instancias federadas.</li>
            <li>Conectate a comunidades específicas según interés o industria.</li>
            <li>Conservás el control de la cuenta: no hay intermediario centralizado.</li>
          </ul>
        `)}
        ${officialLink('https://docs.joinmastodon.org/client/intro/', 'Documentación oficial de Mastodon')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app en la instancia',
      intro: 'Mastodon es federado: primero elegí la instancia y registrá la app OAuth en ella.',
      // The redirect URI is generated from ctx.panelUrl so it matches the deployed panel.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Elegí la instancia donde está tu cuenta (por ejemplo <code>https://mastodon.social</code> o una propia).',
          'Iniciá sesión y andá a <strong>Preferencias → Desarrollo → Nueva aplicación</strong>.',
          'Completá el nombre de la app, el sitio web y agregá la Redirect URI exacta de abajo.',
          'Copiá el <strong>Client key</strong> y el <strong>Client secret</strong> generados.',
          'Autorizá la app para obtener el <strong>Access token</strong> del paso siguiente.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/mastodon/callback`, 'Redirect URI')}
        ${placeholderScreenshot('Pantalla de registro de aplicación en Mastodon')}
        ${officialLink('https://docs.joinmastodon.org/client/token/', 'Cómo obtener un token de acceso en Mastodon')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y permisos',
      intro: 'Ingresá la instancia, las credenciales OAuth y el token de acceso de la app registrada.',
      // Sensitive fields use type 'password' so the browser masks the OAuth secrets.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('mastodon')}
        ${infoBox('warning', 'Scopes necesarios', 'read, write, follow. Para solo publicar toots básicos con imágenes es suficiente <code>read write:media write:statuses</code>.')}
        ${renderWizardFields([
          { name: 'instance_url', label: 'URL de la instancia', type: 'url', required: true, placeholder: 'https://mastodon.social', help: 'Incluí https:// y sin barra final.' },
          { name: 'client_id', label: 'Client ID (client key)', required: true, help: 'Client key de la app que creaste en Preferencias → Desarrollo de tu instancia (paso anterior).' },
          { name: 'client_secret', label: 'Client Secret', type: 'password', required: true, help: 'Client secret de la misma pantalla de la app. Se cifra al guardarse.' },
          { name: 'access_token', label: 'Access token', type: 'password', required: true, help: 'Token de acceso generado tras autorizar la app en tu instancia.' },
        ], ctx.data)}
        ${officialLink('https://docs.joinmastodon.org/api/rest/apps/', 'API de aplicaciones de Mastodon')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el panel pueda leer el perfil y publicar en la instancia indicada.',
      // Test is optional; the backend will call /api/v1/accounts/verify_credentials.
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel consultará la API <code>/api/v1/accounts/verify_credentials</code> para confirmar que el token, el Client ID y la instancia son válidos, y verificará el acceso a los scopes requeridos.')}
        ${infoBox('tip', 'Solución de problemas', 'Si falla, revisá que la URL de la instancia sea exacta, que el token tenga los permisos correctos y que la app no esté suspendida en tu instancia.')}
        ${officialLink('https://docs.joinmastodon.org/api/authentication/', 'Guía de autenticación de Mastodon')}
      `,
    },
    {
      id: 'cw114',
      title: 'Programación nativa (CW-114)',
      intro: 'Opcional: programá toots en el servidor de la instancia con scheduled_statuses, con fallback a la cola propia del panel.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Programación nativa en Mastodon', `
          <ul>
            <li>Con el módulo <code>mastodon_scheduled_statuses</code> activo (Módulos → Redes), al agendar una publicación de Mastodon el panel la programa en el servidor con <code>scheduled_at</code> (mínimo 5 minutos en el futuro) en vez de depender de su propia cola.</li>
            <li>Si la instancia no soporta scheduled statuses o rechaza la fecha (HTTP 422), el panel recae automáticamente en su cola propia de publicaciones (<code>publications</code> pending) y avisa en el log.</li>
            <li>El registro queda en estado success con <code>external_id scheduled:&lt;id&gt;</code>, así la cola propia no lo vuelve a publicar.</li>
            <li>Viene apagado por defecto: sin el módulo, la agenda sigue usando la cola propia como siempre.</li>
          </ul>
        `)}
        ${officialLink('https://docs.joinmastodon.org/methods/scheduled_statuses/', 'Referencia: scheduled_statuses')}
      `,
    },
  ],
};
