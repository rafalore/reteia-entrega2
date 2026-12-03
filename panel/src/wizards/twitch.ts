/**
 * twitch.ts - Twitch integration wizard definition
 *
 * Guided setup that walks administrators through creating a Twitch application
 * at https://dev.twitch.tv/console, configuring the OAuth redirect URI and
 * understanding the scopes needed for chat, clips and stream status.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, redirectUrlBox, stepList, placeholderScreenshot
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * twitchWizard - Guided setup configuration for connecting a Twitch channel.
 */
export const twitchWizard: Wizard = {
  id: 'twitch',
  title: 'Conectar Twitch',
  description: 'Publicá en chat, creá clips y consultá el estado del stream de un canal de Twitch.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11.64 5.93h1.43v4.28h-1.43m3.93-4.28h1.43v4.28h-1.43M7.5 2.5 4.5 5.5v13h4.29l3.43 3.43 3.43-3.43h4.29V5.5L17.14 2.5H7.5M18.86 17.64H15.43l-3 3-3-3H5.57V6.36h13.29v11.28z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Twitch?',
      intro: 'Twitch permite interactuar con comunidades en vivo, publicar mensajes en el chat del canal y crear clips directamente desde el panel.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Envía mensajes al chat del canal durante un stream.</li>
            <li>Creá clips de transmisiones en vivo para compartir.</li>
            <li>Consultá el estado del stream, título, juego y espectadores.</li>
          </ul>
        `)}
        ${officialLink('https://dev.twitch.tv/docs/authentication/', 'Autenticación de Twitch para desarrolladores')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app en Twitch Developer Console',
      intro: 'Registrá una aplicación OAuth en la consola de desarrolladores de Twitch.',
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('twitch')}
        ${stepList([
          'Ingresá a <a href="https://dev.twitch.tv/console" target="_blank">https://dev.twitch.tv/console</a> con tu cuenta de Twitch.',
          'Andá a <strong>Applications → Register Your Application</strong>.',
          'Completá el nombre de la app (por ejemplo <em>Reteia Panel</em>) y la categoría.',
          'Agregá la <strong>OAuth Redirect URL</strong> exacta que se muestra abajo.',
          'Guardá el <strong>Client ID</strong> y el <strong>Client Secret</strong> generados.',
          'Copiá ambos valores en las variables <code>TWITCH_CLIENT_ID</code> y <code>TWITCH_CLIENT_SECRET</code> del panel.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/twitch/callback`, 'OAuth Redirect URL')}
        ${placeholderScreenshot('Pantalla de registro de aplicación en Twitch Developer Console')}
        ${officialLink('https://dev.twitch.tv/console', 'Ir a Twitch Developer Console')}
      `,
    },
    {
      id: 'scopes',
      title: 'Scopes y permisos',
      intro: 'Elegí los scopes según lo que querés hacer con el canal.',
      render: () => `
        ${infoBox('warning', 'Scopes recomendados', `
          <ul>
            <li><code>user:read:email</code> — leer el perfil del usuario que autoriza.</li>
            <li><code>channel:manage:clips</code> — crear clips del canal.</li>
            <li><code>chat:read</code> y <code>chat:edit</code> — leer y enviar mensajes en el chat.</li>
            <li><code>moderator:read:chatters</code> — leer espectadores del chat (opcional).</li>
          </ul>
        `)}
        ${infoBox('tip', 'Configuración por defecto', 'El panel usa el scope definido en <code>TWITCH_SCOPE</code>. Si no está configurado, usa un conjunto seguro por defecto.')}
        ${officialLink('https://dev.twitch.tv/docs/authentication/scopes/', 'Lista de scopes de Twitch')}
      `,
    },
    {
      id: 'connect',
      title: 'Conectar el canal',
      intro: 'Desde el panel, completá un nombre descriptivo y autorizá la app de Twitch.',
      render: () => `
        ${stepList([
          'Andá a <strong>/admin/twitch</strong> en el panel.',
          'Ingresá un nombre descriptivo para el canal y hacé clic en <strong>Conectar Twitch</strong>.',
          'Iniciá sesión en Twitch y autorizá la aplicación.',
          'Al volver al panel, la cuenta aparecerá en la lista con estado <em>active</em>.',
        ])}
        ${infoBox('info', 'Broadcaster ID', 'El panel guarda automáticamente el <code>broadcaster_id</code> del usuario que autoriza. Para publicar en otro canal, ese usuario debe ser moderador o editor del mismo.')}
      `,
    },
    {
      id: 'clip-factory',
      title: 'Clip factory desde VOD con aprobación (CW-116)',
      intro: 'Generá propuestas de clips desde los VODs archivados del canal y mandalas a la bandeja de revisión: el clip solo se crea cuando una persona lo aprueba.',
      render: () => `
        ${infoBox('info', 'Cómo funciona', 'Con el módulo activo, el detalle de la cuenta muestra un botón <strong>Clips VOD</strong> (<code>/admin/twitch/:id/vods</code>) que lista los VODs archivados y propone segmentos de 60 s espaciados. Cada propuesta se encola como ítem <code>review</code> pending en la bandeja unificada y solo al aprobarla desde esa página se crea el clip en Twitch.')}
        ${infoBox('warning', 'Scope y limitación', 'Requiere el scope <code>channel:manage:clips</code>. La API pública de clips captura el momento desde el stream activo: los timestamps de inicio/fin de la propuesta quedan registrados en el ítem para la edición manual del clip.')}
        ${officialLink('https://dev.twitch.tv/docs/api/reference/#create-clip', 'Referencia: Create Clip')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el panel pueda leer el perfil y el estado del stream.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel consultará <code>/helix/users</code> para confirmar que el token es válido, y actualizará el estado de la cuenta.')}
        ${infoBox('tip', 'Solución de problemas', 'Si falla, revisá que el Client ID y Client Secret estén cargados, que la redirect URI coincida exactamente y que el token no haya expirado.')}
        ${officialLink('https://dev.twitch.tv/docs/api/reference/', 'Referencia de la API de Twitch')}
      `,
    },
  ],
};
