/**
 * email-channel.ts - Email service provider connector wizard
 *
 * Configures marketing campaign email providers (Brevo, Resend,
 * Mailchimp/Mandrill, Reteia Mailing or a custom SMTP server), stores
 * credentials encrypted, and verifies the connection in the test step before
 * finishing (Reteia Mailing runs a connection test against the saved API key;
 * other providers send a real test email through the wizard endpoint).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext, WizardField } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields } from '../wizard-framework';
import { escapeHtml } from '../views';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * testEmailField - Optional recipient for a real test send from the test step
 * (button below) or queued once the wizard is saved. Rendered declaratively
 * for every provider except Reteia Mailing.
 */
const testEmailField: WizardField = {
  name: 'test_email',
  label: 'Email de prueba',
  type: 'email',
  placeholder: 'tu@email.com',
  help: 'Podés probar el envío ahora con el botón de abajo o dejarlo para después de guardar.',
};

/**
 * emailChannelWizard - Wizard definition for the email service provider connector.
 */
export const emailChannelWizard: Wizard = {
  id: 'email-channel',
  title: 'Configuración del canal de email',
  description: 'Conectá Brevo, Resend, Mailchimp, SMTP o Reteia Mailing para enviar campañas de marketing desde el composer.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
  steps: [
    {
      id: 'provider',
      title: 'Elegir proveedor',
      intro: 'Seleccioná el servicio de email que usarás para campañas.',
      fields: [
        {
          name: 'provider',
          label: 'Proveedor',
          type: 'select',
          required: true,
          value: 'brevo',
          help: 'Estos proveedores envían campañas de marketing masivas. Para el email transaccional del sitio (altas, notificaciones, recuperación de clave) usá el paso «Email» (6.a) del wizard inicial: es un canal aparte.',
          options: [
            { value: 'brevo', label: 'Brevo' },
            { value: 'resend', label: 'Resend' },
            { value: 'mailchimp', label: 'Mailchimp (Mandrill)' },
            { value: 'smtp', label: 'SMTP propio' },
            { value: 'reteiamailing', label: 'Reteia Mailing (marketing)' },
          ],
        },
      ],
    },
    {
      id: 'credentials',
      title: 'Credenciales',
      intro: 'Completá los datos de conexión. La API key se cifra antes de guardarse.',
      render: (ctx: WizardStepContext) => {
        // Provider selected in the first step drives which credential fields render.
        const provider = String(ctx.data.provider || 'brevo');
        const isSmtp = provider === 'smtp';
        const isReteiaMailing = provider === 'reteiamailing';
        // Reteia mailing has no public API docs link in this step; the campaigns
        // UI lives at /admin/settings/envialosimple/campaigns.
        const apiKeyPlaceholder = isReteiaMailing
          ? 'Pegá tu API key de Reteia mailing'
          : provider === 'brevo' ? 'xkeysib-...' : provider === 'resend' ? 're_...' : '...';
        return `
          ${serviceTutorialPanel('email-campaigns')}
          ${renderWizardFields([
            { name: 'name', label: 'Nombre identificatorio', type: 'text', required: true, placeholder: 'Ej: Brevo marketing', value: ctx.data.name },
            { name: 'from_name', label: 'Nombre remitente', type: 'text', required: true, placeholder: 'Reteia', value: ctx.data.from_name },
            { name: 'from_email', label: 'Email remitente', type: 'email', required: true, placeholder: 'noreply@empresa.com', value: ctx.data.from_email },
            // Render SMTP fields for a custom server; otherwise render API-key fields.
            ...(isSmtp ? ([
              // Standard SMTP submission port; user can override if the server uses another.
              { name: 'smtp_host', label: 'Servidor SMTP', type: 'text', required: true, placeholder: 'smtp.gmail.com', value: ctx.data.smtp_host, help: 'El servidor de salida de tu correo: lo encontrás en la configuración SMTP de tu proveedor (p. ej. smtp.gmail.com, smtp.office365.com).' },
              { name: 'smtp_port', label: 'Puerto', type: 'number', required: true, value: ctx.data.smtp_port || 587 },
              { name: 'smtp_user', label: 'Usuario SMTP', type: 'text', required: true, placeholder: 'usuario@ejemplo.com', value: ctx.data.smtp_user, help: 'Tu dirección de email completa en ese servidor.' },
              // SMTP password; encrypted at rest before persistence.
              { name: 'smtp_pass', label: 'Contraseña SMTP', type: 'password', placeholder: '••••••••', value: ctx.data.smtp_pass, help: 'Si usás Gmail u Outlook, generá una "contraseña de aplicación" en la configuración de seguridad de tu cuenta. Se cifra al guardarse.' },
              // Default to TLS/SSL unless the user explicitly disables it.
              { name: 'smtp_secure', label: 'Usar TLS/SSL', type: 'checkbox', value: ctx.data.smtp_secure !== false, help: 'Recomendado para conexiones seguras.' },
            ] as WizardField[]) : ([
              // Provider API key; encrypted at rest before persistence.
              { name: 'api_key', label: 'API key', type: 'password', required: true, placeholder: apiKeyPlaceholder, value: ctx.data.api_key, help: 'La creás en la consola del proveedor (links oficiales debajo; para Reteia mailing, en tu cuenta de Reteia mailing). Se cifra al guardarse.' },
              { name: 'endpoint', label: 'Endpoint (opcional)', type: 'url', placeholder: 'URL personalizada del proveedor', value: ctx.data.endpoint, help: 'Opcional: solo si tu proveedor usa una URL regional o personalizada; si no sabés qué es, dejalo vacío.' },
            ] as WizardField[])),
          ], ctx.data)}
          <div style="margin-top:12px;">
            ${isReteiaMailing
              ? infoBox('tip', 'Reteia mailing', 'Las campañas se envían desde <a href="/admin/settings/envialosimple/campaigns">Reteia mailing</a>. Este paso solo verifica que la API key funcione.')
              : `${officialLink('https://developers.brevo.com/docs/getting-started', 'Brevo docs')}
            ${officialLink('https://resend.com/docs/api-reference/introduction', 'Resend docs')}
            ${officialLink('https://mailchimp.com/developer/', 'Mailchimp docs')}`}
          </div>
        `;
      },
    },
    {
      id: 'test',
      title: 'Test de envío',
      intro: 'Probá la conexión antes de guardar: «Guardar y finalizar» se habilita cuando el test dé OK.',
      skippable: true,
      fields: [testEmailField],
      // Reteia Mailing has no single-send API: the step shows the connection
      // test result (populated by GET /admin/wizard/:id as ctx.mailingTestResult)
      // and blocks finish until it succeeds. Other providers keep the
      // declarative test_email field plus a real send button (endpoint pending).
      render: (ctx: WizardStepContext) => {
        if (String(ctx.data.provider || 'brevo') === 'reteiamailing') {
          const result = ctx.mailingTestResult;
          const ok = Boolean(result && result.success);
          let body: string;
          if (!result) {
            body = infoBox('warning', 'Test de conexión', 'Todavía no hay un resultado de test. Guardá el paso de credenciales y volvé a este paso.');
          } else if (result.skipped) {
            body = infoBox('warning', 'Test de conexión', escapeHtml(result.error || 'Falta la API key. Volvé al paso de credenciales.'));
          } else if (result.success) {
            const profile = result.profile;
            const detail = profile
              ? `${escapeHtml(profile.name || profile.email || 'Cuenta verificada')}${profile.email && profile.name ? ` (${escapeHtml(profile.email)})` : ''}`
              : 'La API key funciona correctamente.';
            body = infoBox('success', 'Conexión exitosa', `Reteia Mailing respondió correctamente: ${detail}`);
          } else {
            body = infoBox('warning', 'No se pudo conectar', escapeHtml(result.error || 'Error desconocido al contactar Reteia Mailing.'));
          }
          return `
            <div data-role="wizard-test-gate" data-mode="reteiamailing" data-ok="${ok}">
              ${body}
              ${ok ? '' : infoBox('tip', 'Guardar bloqueado', 'El botón «Guardar y finalizar» se habilita cuando el test de conexión dé OK. Volvé al paso de credenciales, verificá la API key y guardá.')}
            </div>
            <script>
            (() => {
              const gate = document.querySelector('[data-role="wizard-test-gate"][data-mode="reteiamailing"]');
              if (!gate) return;
              const finish = document.querySelector('button[value="finish"]');
              if (finish) finish.disabled = gate.dataset.ok !== 'true';
            })();
            </script>
          `;
        }
        const provider = escapeHtml(String(ctx.data.provider || 'brevo'));
        return `
          ${renderWizardFields([testEmailField], ctx.data)}
          <div data-role="wizard-test-gate" data-mode="send" data-provider="${provider}">
            <button type="button" class="btn btn-secondary" data-action="test-email-send" style="margin-top:10px;">Enviar email de prueba ahora</button>
            <div data-role="email-test-result" style="margin-top:10px"></div>
          </div>
          <script>
          (() => {
            const btn = document.querySelector('[data-action="test-email-send"]');
            if (!btn) return;
            const csrfMatch = document.cookie.match(/csrf_token=([^;]+)/);
            const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : '';
            const finish = document.querySelector('button[value="finish"]');
            btn.addEventListener('click', async () => {
              const emailEl = document.querySelector('[name="test_email"]');
              const out = document.querySelector('[data-role="email-test-result"]');
              const email = emailEl ? emailEl.value.trim() : '';
              if (!email) {
                out.innerHTML = '<div class="info-box info-box-warning"><strong>Falta el destinatario</strong><div>Completá el campo «Email de prueba» y probá de nuevo.</div></div>';
                return;
              }
              out.innerHTML = '<em>Enviando email de prueba…</em>';
              btn.disabled = true;
              try {
                const res = await fetch('/admin/wizard/email-channel/test-send', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'x-csrf-token': csrfToken },
                  body: JSON.stringify({ test_email: email })
                });
                if (res.status === 404) {
                  out.innerHTML = '<div class="info-box info-box-info"><strong>Test en caliente todavía no disponible</strong><div>El envío de prueba inmediato todavía no está deployado en este panel. El email de prueba se enviará al finalizar el wizard.</div></div>';
                  return;
                }
                const data = await res.json();
                if (data.success) {
                  out.innerHTML = '<div class="info-box info-box-success"><strong>Email de prueba enviado</strong><div>Revisá la bandeja de ' + email + '.</div></div>';
                  if (finish) finish.disabled = false;
                } else {
                  out.innerHTML = '<div class="info-box info-box-warning"><strong>No se pudo enviar</strong><div>' + String(data.error || 'Error desconocido') + '</div></div>';
                  if (finish) finish.disabled = true;
                }
              } catch (e) {
                out.innerHTML = '<div class="info-box info-box-warning"><strong>No se pudo probar</strong><div>' + e.message + '</div></div>';
              } finally {
                btn.disabled = false;
              }
            });
          })();
          </script>
        `;
      },
    },
  ],
};
