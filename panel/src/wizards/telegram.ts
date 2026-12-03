/**
 * telegram.ts - Telegram integration wizard definition.
 *
 * Guides the user through creating a Telegram bot with @BotFather, adding it to
 * a channel or group, and collecting the bot token and chat ID required by the
 * panel. The wizard is informational: the actual account is saved from the
 * Telegram accounts page.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields, placeholderScreenshot, stepList } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * telegramWizard - Guided setup for connecting a Telegram bot.
 */
export const telegramWizard: Wizard = {
  id: 'telegram',
  title: 'Conectar Telegram',
  description: 'Publicá mensajes de texto e imágenes en canales o grupos de Telegram mediante un bot.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 0 0-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Telegram?',
      intro: 'Telegram permite publicar en canales y grupos con una API simple, estable y sin límites de caracteres restrictivos.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá automáticamente en canales o grupos de Telegram desde el panel.</li>
            <li>Adjuntá imágenes del borrador como foto con pie de página.</li>
            <li>Ideal para avisos internos, newsletters o comunidades.</li>
          </ul>
        `)}
        ${officialLink('https://core.telegram.org/bots', 'Documentación oficial de bots de Telegram')}
        ${officialLink('https://core.telegram.org/bots/tutorial', 'Tutorial: creá tu primer bot')}
      `,
    },
    {
      id: 'botfather',
      title: 'Crear el bot con @BotFather',
      intro: 'Telegram no usa OAuth. Creás un bot, obtenés un token y lo agregás como administrador del canal o grupo.',
      render: () => `
        ${stepList([
          'Abrí Telegram y buscá el contacto <a href="https://t.me/botfather" target="_blank" rel="noopener noreferrer">@BotFather</a>.',
          'Enviá el comando <code>/newbot</code> y seguí las instrucciones.',
          'Asignale un nombre (p. ej. <em>Mi Empresa</em>) y un username que termine en <em>bot</em>.',
          'Copiá el <strong>token</strong> que te devuelve @BotFather; se muestra una sola vez.',
        ])}
        ${placeholderScreenshot('Pantalla de @BotFather creando un nuevo bot')}
        ${infoBox('warning', 'Seguridad', 'No compartas el bot token. Si lo perdés o se filtra, revocalo con /revoke en @BotFather y actualizalo en el panel.')}
      `,
    },
    {
      id: 'chat',
      title: 'Agregar el bot a un canal o grupo',
      intro: 'El bot necesita permisos para enviar mensajes en el destino que elijas.',
      render: () => `
        ${stepList([
          'Creá un canal o grupo nuevo, o usá uno existente.',
          'Agregá al bot como <strong>administrador</strong> del canal/grupo.',
          'Concedele los permisos para publicar mensajes y, opcionalmente, fijar mensajes.',
          'Obtené el <strong>Chat ID</strong>: enviá un mensaje al canal y usá la API <code>https://api.telegram.org/bot&lt;token&gt;/getUpdates</code>, o usá el username precedido por <code>@</code>.',
        ])}
        ${placeholderScreenshot('Pantalla de administradores de un canal de Telegram')}
        ${infoBox('tip', 'Chat ID numérico', 'Los canales privados suelen tener un ID negativo que empieza con <code>-100</code>. Los grupos también pueden usar username público si lo tienen.')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales de Telegram',
      intro: 'Completá los datos del bot y del destino. El guardado real se hace desde la página de cuentas.',
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('telegram')}
        ${infoBox('info', '¿Dónde se guarda?', 'Esta pantalla es orientativa. Guardá la cuenta desde <strong>Cuentas Telegram → Agregar cuenta Telegram</strong> para que se cifre y valide correctamente.')}
        ${renderWizardFields([
          { name: 'name', label: 'Nombre identificatorio', placeholder: 'Ej: Canal de novedades', required: true },
          { name: 'bot_token', label: 'Bot token', type: 'password', required: true, help: 'El token que te dio @BotFather.' },
          { name: 'chat_id', label: 'Chat ID', required: true, help: 'Ej: -1001234567890 o @canalusuario' },
          { name: 'username', label: 'Username del canal (opcional)', placeholder: '@canalusuario', help: 'Permite generar el enlace público a la publicación.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'hitl',
      title: 'Botones inline HITL y Business Bots',
      intro: 'Opcionales: aprobación manual de borradores con botones inline, y soporte para Telegram Business.',
      render: () => `
        ${infoBox('info', 'Aprobación HITL con botones inline', `
          <ul>
            <li>Con el módulo <code>telegram_hitl_approval</code> activo (Módulos → Redes), los borradores no se publican directo: el panel envía el mensaje al chat con botones <strong>Aprobar y publicar</strong> / <strong>Rechazar</strong>.</li>
            <li>La decisión la toma siempre una persona desde Telegram; el webhook <code>POST /webhooks/telegram</code> la ejecuta y deja auditoría.</li>
            <li>Configuración: definí <code>TELEGRAM_WEBHOOK_SECRET</code> en <code>.env</code> y registrá el webhook con <code>setWebhook</code> usando el mismo <code>secret_token</code> y la URL pública del panel.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Business Bots', 'Si tu bot está conectado a una cuenta con Telegram Business, pasá el <code>business_connection_id</code> en la llamada de publicación (o en el test de conexión) para publicar en modo Business y validar la conexión con <code>getBusinessConnection</code> (Bot API 7.2+).')}
        ${officialLink('https://core.telegram.org/bots/api#inlinekeyboardmarkup', 'Referencia: botones inline')}
        ${officialLink('https://core.telegram.org/bots/api#businessbots', 'Referencia: Business Bots')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el panel pueda validar el token y leer la información del chat.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Qué hace el test', 'El panel llamará a <code>getMe</code> para validar el token y a <code>getChat</code> para confirmar que puede leer el destino. Si falla, revisá que el bot sea administrador del canal y que el Chat ID sea correcto.')}
        ${infoBox('tip', 'Próximo paso', 'Después de guardar la cuenta en <strong>Cuentas Telegram</strong>, usá el botón <strong>Test conexión</strong> para validarla.')}
        ${officialLink('https://core.telegram.org/bots/api', 'Referencia de la Telegram Bot API')}
      `,
    },
  ],
};
