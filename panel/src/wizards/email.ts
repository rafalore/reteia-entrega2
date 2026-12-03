/**
 * email.ts - Email provider configuration wizard
 *
 * Defines the interactive wizard used to configure transactional and notification
 * email delivery in the Reteia panel. It guides the administrator through selecting
 * an email provider (SMTP, SendGrid, Mailgun, etc.), entering credentials or server
 * settings, and sending a test message to verify the configuration.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext, WizardField } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * emailWizard - Interactive wizard for configuring outbound email delivery.
 * @returns Wizard object consumed by the wizard framework to render the email setup UI.
 */
export const emailWizard: Wizard = {
  id: 'email',
  title: 'Configuración de email',
  description: 'Configurá cómo el panel envía notificaciones, reportes y emails transaccionales.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
  steps: [
    {
      id: 'provider',
      title: 'Elegir proveedor',
      intro: 'Podés usar SMTP tradicional o un servicio de email transaccional/marketing.',
      fields: [
        {
          name: 'provider_type',
          label: 'Proveedor',
          type: 'select',
          required: true,
          value: 'smtp',
          options: [
            { value: 'smtp', label: 'SMTP (Gmail, Outlook, servidor propio)' },
            { value: 'sendgrid', label: 'SendGrid' },
            { value: 'mailgun', label: 'Mailgun' },
            { value: 'mailchimp', label: 'Mailchimp / Mandrill' },
            { value: 'brevo', label: 'Brevo (Sendinblue)' },
            { value: 'postmark', label: 'Postmark' },
            { value: 'resend', label: 'Resend' },
          ],
        },
      ],
    },
    {
      id: 'credentials',
      title: 'Servidor y credenciales',
      intro: 'Ingresá los datos de conexión de tu proveedor.',
      render: (ctx: WizardStepContext) => {
        // Read the selected provider, defaulting to SMTP if the user has not chosen yet.
        const provider = String(ctx.data.provider_type || 'smtp');
        // Flag used to branch the rendered form between SMTP server fields and API-key fields.
        const smtp = provider === 'smtp';
        return `
          ${serviceTutorialPanel('email-smtp')}
          ${infoBox('warning', 'Credenciales seguras', 'Las contraseñas y API keys se almacenan encriptadas en la base de datos.')}
          ${renderWizardFields([
            { name: 'from_address', label: 'Dirección de envío', type: 'email', required: true, placeholder: 'panel@ejemplo.com' },
            { name: 'from_name', label: 'Nombre remitente', placeholder: 'Panel de Ejemplo' },
            ...(smtp ? ([
              { name: 'smtp_host', label: 'Servidor SMTP', type: 'text', required: true, placeholder: 'smtp.gmail.com', help: 'El servidor de salida de tu correo: lo encontrás en la configuración SMTP de tu proveedor (p. ej. smtp.gmail.com, smtp.office365.com).' },
              { name: 'smtp_port', label: 'Puerto', type: 'number', required: true, value: ctx.data.smtp_port || 587 },
              { name: 'smtp_user', label: 'Usuario', type: 'text', required: true, placeholder: 'usuario@ejemplo.com', help: 'Tu dirección de email completa en ese servidor.' },
              { name: 'smtp_pass', label: 'Contraseña', type: 'password', placeholder: '••••••••', help: 'Si usás Gmail u Outlook, generá una "contraseña de aplicación" en la configuración de seguridad de tu cuenta. Se cifra al guardarse.' },
              // Default TLS/SSL to enabled unless the saved configuration explicitly disabled it.
              { name: 'smtp_secure', label: 'Usar TLS/SSL', type: 'checkbox', help: 'Recomendado. Deshabilitar solo para servidores de prueba sin cifrado.', value: ctx.data.smtp_secure !== false },
            ] as WizardField[]) : ([
              { name: 'api_key', label: 'API key', type: 'password', required: true, placeholder: 'API key del proveedor', help: 'La creás en la consola de tu proveedor (links oficiales debajo). Se cifra al guardarse.' },
              { name: 'endpoint', label: 'Endpoint (opcional)', type: 'url', placeholder: 'Solo si el proveedor lo requiere', help: 'Opcional: solo algunos proveedores o instancias regionales lo necesitan; si no sabés qué es, dejalo vacío.' },
            ] as WizardField[])),
          ], ctx.data)}
          <div class="wizard-provider-links" style="margin-top:12px;">
            ${officialLink('https://docs.sendgrid.com/ui/account-and-settings/api-keys', 'SendGrid: crear API key')}
            ${officialLink('https://documentation.mailgun.com/en/latest/api_intro.html#authentication', 'Mailgun: autenticación')}
            ${officialLink('https://developers.brevo.com/docs/getting-started', 'Brevo: getting started')}
            ${officialLink('https://postmarkapp.com/developer', 'Postmark developer docs')}
            ${officialLink('https://resend.com/docs/api-reference/introduction', 'Resend API docs')}
          </div>
        `;
      },
    },
    {
      id: 'test',
      title: 'Test de envío',
      intro: 'Enviá un email de prueba para confirmar que todo funciona.',
      // The test step is optional: users can finish the wizard without sending a message.
      skippable: true,
      fields: [
        { name: 'test_email', label: 'Email de prueba', type: 'email', placeholder: 'tu@email.com', help: 'Si lo completás, el panel intentará enviar un email de prueba al finalizar.' },
      ],
    },
  ],
};
