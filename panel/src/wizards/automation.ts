/**
 * automation.ts - Automation webhooks onboarding wizard
 *
 * Guided setup for Zapier, Make, n8n and custom webhook integrations. This wizard
 * only collects and stores configuration; real OAuth/API calls are intentionally
 * not performed here.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, codeBlock, renderWizardFields, stepList } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

export const automationWizard: Wizard = {
  id: 'automation',
  title: 'Automatizaciones (webhooks)',
  description: 'Conectá Reteia con Zapier, Make, n8n u otros servicios mediante webhooks entrantes y salientes.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M6 9v6"/><path d="M18 9v6"/><path d="M9 6h6"/><path d="M9 18h6"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué vas a configurar?',
      intro: 'Este asistente crea una integración de webhooks para automatizar flujos con Zapier, Make, n8n o cualquier endpoint personalizado.',
      render: () => `
        ${infoBox('info', 'Alcance actual', `
          <ul>
            <li>Se guarda la configuración en la base de datos; secretos se cifran antes de persistirse.</li>
            <li>Eventos salientes: <code>post.published</code>, <code>post.scheduled</code>, <code>post.failed</code>, <code>draft.approved</code>.</li>
            <li>Eventos entrantes: se reciben en <code>/api/webhooks/&lt;provider&gt;</code> y se valida la firma HMAC-SHA256.</li>
            <li>No se realizan llamadas reales a OAuth/API desde este wizard.</li>
          </ul>
        `)}
      `,
    },
    {
      id: 'provider',
      title: 'Proveedor y dirección',
      intro: 'Elegí el proveedor y el sentido del webhook.',
      fields: [
        {
          name: 'automation_name',
          label: 'Nombre identificatorio',
          type: 'text',
          required: true,
          value: 'Automatización principal',
        },
        {
          name: 'automation_provider',
          label: 'Proveedor',
          type: 'select',
          required: true,
          options: [
            { value: 'zapier', label: 'Zapier' },
            { value: 'make', label: 'Make (Integromat)' },
            { value: 'n8n', label: 'n8n' },
            { value: 'custom', label: 'Personalizado' },
          ],
        },
        {
          name: 'automation_direction',
          label: 'Dirección',
          type: 'select',
          required: true,
          options: [
            { value: 'outbound', label: 'Saliente (Reteia → proveedor)' },
            { value: 'inbound', label: 'Entrante (proveedor → Reteia)' },
            { value: 'bidirectional', label: 'Bidireccional' },
          ],
        },
        {
          name: 'automation_is_active',
          label: 'Activar integración',
          type: 'checkbox',
          value: true,
        },
      ],
    },
    {
      id: 'outbound',
      title: 'Configuración saliente',
      intro: 'Completá solo si la dirección incluye webhooks salientes.',
      // CW-126: embedded tutorial explains how to create the receiving webhook.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('automation-webhooks')}
        ${renderWizardFields([
          {
            name: 'automation_webhook_url',
            label: 'URL del webhook de destino',
            type: 'url',
            placeholder: 'https://hooks.zapier.com/hooks/catch/...',
            help: 'URL a la que Reteia enviará los eventos seleccionados.',
          },
          {
            name: 'automation_secret',
            label: 'Secret compartido (saliente)',
            type: 'password',
            placeholder: '••••••••',
            help: 'Se usa para firmar el cuerpo con HMAC-SHA256. Se cifra antes de guardarse.',
          },
          {
            name: 'automation_events',
            label: 'Eventos a enviar',
            type: 'textarea',
            value: 'post.published,post.scheduled,post.failed,draft.approved',
            rows: 4,
            help: 'Lista separada por comas. Eventos soportados: post.published, post.scheduled, post.failed, draft.approved.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'inbound',
      title: 'Configuración entrante',
      intro: 'Completá solo si la dirección incluye webhooks entrantes.',
      fields: [
        {
          name: 'automation_signing_secret',
          label: 'Secret de firma (entrante)',
          type: 'password',
          placeholder: '••••••••',
          help: 'Secret que el proveedor usa para firmar las peticiones que recibimos. Se cifra antes de guardarse.',
        },
      ],
    },
    {
      id: 'endpoint',
      title: 'Endpoint público',
      intro: 'Copiá esta URL en tu proveedor para enviar webhooks entrantes.',
      render: (ctx: WizardStepContext) => {
        const provider = String(ctx.data.automation_provider || 'custom');
        return `
          ${infoBox('tip', 'URL de recepción', `
            <p>El endpoint es único por proveedor. Reteia resuelve la última integración activa configurada para <code>${provider}</code>.</p>
          `)}
          ${codeBlock(`${ctx.panelUrl}/api/webhooks/${provider}`, 'text')}
          ${infoBox('warning', 'Validación de firma', 'Si configurás un <strong>Secret de firma (entrante)</strong>, Reteia rechazará peticiones sin firma o con firma inválida.')}
        `;
      },
    },
    {
      id: 'summary',
      title: 'Resumen',
      intro: 'Revisá la configuración antes de guardarla.',
      render: () => `
        ${infoBox('success', 'Próximos pasos', `
          <ul>
            <li>Guardá la integración para que aparezca en <strong>/admin/integrations/automation</strong>.</li>
            <li>Desde la grilla podrás editarla, eliminarla o enviar un payload de prueba.</li>
            <li>Para webhooks salientes, asegurate de que el endpoint destino acepte el header <code>X-Webhook-Signature</code>.</li>
          </ul>
        `)}
      `,
    },
  ],
};
