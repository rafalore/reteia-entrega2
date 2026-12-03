/**
 * reddit.ts - Reddit integration wizard definition.
 *
 * Guides the user through creating an installed-app OAuth application on
 * Reddit, configuring the Client ID in the panel, and completing the OAuth
 * flow. Consumed by the generic wizard framework.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, redirectUrlBox, placeholderScreenshot, stepList
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

const REDDIT_ICON = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.01 4.744c.688 0 1.25.561 1.25 1.249a1.25 1.25 0 0 1-2.498.056l-2.597-.547-.8 3.747c1.824.07 3.48.632 4.674 1.488.308-.309.73-.491 1.207-.491.968 0 1.754.786 1.754 1.754 0 .716-.435 1.333-1.01 1.614a3.111 3.111 0 0 1 .042.52c0 2.694-3.13 4.87-7.004 4.87-3.874 0-7.004-2.176-7.004-4.87 0-.183.015-.366.043-.534A1.748 1.748 0 0 1 4.028 12c0-.967.786-1.753 1.753-1.753.474 0 .896.181 1.205.49 1.207-.883 2.878-1.43 4.744-1.487l.885-4.182a.342.342 0 0 1 .14-.197.35.35 0 0 1 .238-.042l2.906.617a1.214 1.214 0 0 1 1.108-.701zM9.25 12C8.561 12 8 12.562 8 13.25c0 .687.561 1.248 1.25 1.248.687 0 1.248-.561 1.248-1.249 0-.688-.561-1.249-1.249-1.249zm5.5 0c-.687 0-1.248.561-1.248 1.25 0 .687.561 1.248 1.249 1.248.688 0 1.249-.561 1.249-1.249 0-.687-.562-1.249-1.25-1.249zm-5.466 3.99a.327.327 0 0 0-.231.094.332.332 0 0 0 0 .468c.842.842 2.484.913 2.961.913.477 0 2.105-.056 2.961-.913a.331.331 0 0 0-.469-.468c-.547.548-1.871.667-2.492.667-.62 0-1.945-.119-2.492-.667a.326.326 0 0 0-.238-.094z"/></svg>`;

/**
 * redditWizard - Guided setup for connecting a Reddit account.
 */
export const redditWizard: Wizard = {
  id: 'reddit',
  title: 'Conectar Reddit',
  description: 'Publicá posts de texto, enlaces o media en subreddits y leé el inbox de la cuenta.',
  icon: REDDIT_ICON,
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Reddit?',
      intro: 'Reddit es una red de comunidades (subreddits) organizadas por temas, ideal para alcance orgánico en nichos específicos.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá posts de texto, enlaces o media en subreddits relevantes.</li>
            <li>Leé mensajes y menciones desde el inbox unificado del panel.</li>
            <li>Usá el flujo OAuth de app instalada sin necesidad de client secret.</li>
          </ul>
        `)}
        ${officialLink('https://www.reddit.com/dev/api/', 'Documentación oficial de la API de Reddit')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app instalada en Reddit',
      intro: 'Reddit usa el flujo OAuth para apps instaladas: solo necesitás el Client ID y una Redirect URI exacta.',
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('reddit')}
        ${stepList([
          'Iniciá sesión en Reddit y andá a <strong>Preferencias → Apps</strong>.',
          'Hacé clic en <strong>crear otra app...</strong> y seleccioná <em>installed app</em>.',
          'Completá el nombre (por ejemplo <code>Reteia Panel</code>) y agregá la Redirect URI exacta de abajo.',
          'Copiá el Client ID (cadena alfanumérica debajo del nombre de la app).',
          'Configurá <code>REDDIT_CLIENT_ID</code> en el panel y reiniciá el servidor.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/reddit/callback`, 'Redirect URI')}
        ${placeholderScreenshot('Pantalla de registro de app en Reddit')}
        ${officialLink('https://github.com/reddit-archive/reddit/wiki/OAuth2', 'Guía OAuth2 de Reddit')}
      `,
    },
    {
      id: 'scopes',
      title: 'Permisos (scopes)',
      intro: 'El conector de Reddit solicita los permisos mínimos necesarios para identidad, publicación y lectura.',
      render: () => `
        ${infoBox('info', 'Scopes requeridos', `
          <ul>
            <li><code>identity</code>: leer el nombre de usuario y avatar.</li>
            <li><code>submit</code>: publicar posts en subreddits.</li>
            <li><code>read</code>: leer el inbox de mensajes.</li>
          </ul>
        `)}
        ${infoBox('warning', 'Importante', 'No modifiqués los scopes desde la app de Reddit; deben coincidir exactamente con los que espera el panel.')}
        ${officialLink('https://www.reddit.com/dev/api/oauth/', 'Scopes OAuth de Reddit')}
      `,
    },
    {
      id: 'cw119-devvit',
      title: 'Runtime Devvit (CW-119, opt-in)',
      intro: 'Modalidad adicional para desarrollar apps Devvit: triggers, jobs programados, webhooks entrantes y posts interactivos.',
      render: () => `
        ${infoBox('warning', 'Opt-in: la app clásica sigue siendo el default', 'Por Responsible Builder Policy, el conector clásico (OAuth instalado) sigue siendo la modalidad por defecto. Devvit es opt-in y conviene cuando desarrollás una app que corre en la infraestructura de Reddit.')}
        ${infoBox('info', 'Qué valida el panel', `
          <ul>
            <li><strong>Triggers</strong>: eventos soportados (PostSubmit, CommentSubmit, etc.) con su handler.</li>
            <li><strong>Jobs programados</strong>: expresiones cron de 5 campos con su handler.</li>
            <li><strong>Webhooks entrantes</strong>: firma HMAC-SHA256 (header <code>X-Devvit-Signature</code>) + allowlist de tipos aceptados.</li>
            <li><strong>Posts interactivos</strong>: descriptor Blocks (título + descripción) que la app Devvit renderiza.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Dónde corre', 'Devvit corre en la infra de Reddit: el panel valida y empaqueta las configuraciones; tu app Devvit (generada aparte) las registra con Devvit.addTrigger / Devvit.addSchedulerJob.')}
        ${officialLink('https://developers.reddit.com/docs/', 'Documentación oficial de Devvit')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Una vez completado el OAuth, el panel validará el token consultando /api/v1/me.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel consulta la API <code>/api/v1/me</code> para confirmar que el access token es válido y que los scopes asignados permiten lectura de identidad.')}
        ${infoBox('tip', 'Solución de problemas', 'Si falla, revisá que el Client ID sea el de una app <em>installed app</em>, que la Redirect URI sea exacta y que los scopes sean <code>identity submit read</code>.')}
        ${officialLink('https://www.reddit.com/dev/api/', 'Referencia de API de Reddit')}
      `,
    },
  ],
};
