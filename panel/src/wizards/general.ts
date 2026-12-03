/**
 * general.ts - General configuration wizard
 *
 * Defines the "general" wizard used during Reteia panel onboarding. It gathers
 * core organization settings such as company name, public URL, timezone,
 * default language, notification endpoints and initial administrator users.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, codeBlock, variableTag
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';
import { LEAD_AREAS } from '../crm/canonical';

/**
 * generalWizard - Wizard definition for general organization setup.
 *
 * Collects the base organization profile, public URL, locale, notification
 * channels and an initial admin user. These values seed the panel's runtime
 * configuration and are referenced by scheduling, email and user-management
 * modules.
 */
export const generalWizard: Wizard = {
  id: 'general',
  title: 'Configuración general',
  description: 'Configurá los datos base de tu organización, notificaciones y usuarios iniciales.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06-.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  steps: [
    {
      id: 'company',
      title: 'Nombre de la empresa / marca',
      intro: 'Este nombre se usa en emails, notificaciones y como variable en los prompts maestros.',
      fields: [
        { name: 'company_name', label: 'Nombre de la empresa', required: true, placeholder: 'Ej: Acme S.A.' },
        { name: 'website_name', label: 'Nombre del sitio web', placeholder: 'Ej: Acme Blog', help: 'Si es distinto al nombre de la empresa.' },
      ],
    },
    {
      id: 'url',
      title: 'URL del sitio web',
      intro: 'La URL pública de tu marca. Se usa para generar links, previsualizar contenido y en los prompts.',
      fields: [
        { name: 'website_url', label: 'URL del sitio web', type: 'url', required: true, placeholder: 'https://www.ejemplo.com' },
      ],
    },
    {
      id: 'locale',
      title: 'Zona horaria e idioma',
      intro: 'Definí el idioma por defecto del panel y la zona horaria para programaciones.',
      fields: [
        {
          name: 'timezone',
          label: 'Zona horaria',
          type: 'select',
          required: true,
          // Default timezone for scheduling and timestamps.
          value: 'America/Argentina/Buenos_Aires',
          options: [
            { value: 'America/Argentina/Buenos_Aires', label: 'Argentina (Buenos Aires)' },
            { value: 'America/Asuncion', label: 'Paraguay (Asunción)' },
            { value: 'America/Sao_Paulo', label: 'Brasil (São Paulo)' },
            { value: 'America/Mexico_City', label: 'México (Ciudad de México)' },
            { value: 'Europe/Madrid', label: 'España (Madrid)' },
            { value: 'UTC', label: 'UTC' },
          ],
        },
        {
          name: 'language',
          label: 'Idioma por defecto',
          type: 'select',
          required: true,
          // Default panel language.
          value: 'es',
          options: [
            { value: 'es', label: 'Español' },
            { value: 'en', label: 'Inglés' },
            { value: 'pt', label: 'Portugués' },
          ],
        },
      ],
    },
    {
      id: 'notifications',
      title: 'Configuración de notificaciones',
      intro: 'Elegí dónde querés recibir alertas del panel (errores, publicaciones, reportes).',
      // CW-126: embedded tutorial explains how to create the Slack webhook.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('slack')}
        ${renderWizardFields([
          { name: 'notification_email_to', label: 'Email de destino', type: 'email', placeholder: 'admin@ejemplo.com' },
          { name: 'notification_email_from', label: 'Email remitente', type: 'email', placeholder: 'panel@ejemplo.com' },
          // Optional external Slack webhook for panel alerts.
          { name: 'slack_webhook_url', label: 'Webhook de Slack', type: 'url', placeholder: 'https://hooks.slack.com/services/...', help: 'Opcional. Si lo completás, el panel enviará alertas a Slack.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'inbound-notify',
      title: 'Aviso de mensajes entrantes (opcional)',
      intro: 'Activá el aviso inmediato cuando llega un comentario, mención, mensaje privado o reseña nuevo a la bandeja social. Solo si lo querés; la bandeja funciona igual sin él.',
      skippable: true,
      // CW-140: los campos se declaran además del render para que
      // parseStepFields normalice el checkbox desmarcado como false (no como
      // ausencia de clave). Mismo patrón que home-agentico (CW-138 H5).
      fields: [
        { name: 'inbound_notify_enabled', label: 'Avisarme cuando llega un mensaje nuevo', type: 'checkbox', placeholder: 'Aviso de mensajes entrantes' },
      ],
      render: (ctx: WizardStepContext) => `
        ${infoBox('tip', 'Totalmente opcional', 'Si no lo activás ahora, la bandeja social queda como está. Podés prenderlo o apagarlo después desde Módulos.')}
        ${renderWizardFields([
          { name: 'inbound_notify_enabled', label: 'Avisarme cuando llega un mensaje nuevo', type: 'checkbox', placeholder: 'Aviso de mensajes entrantes', help: 'Cuando llega un mensaje, mención, mensaje privado o reseña nuevo al inbox social, avisá primero por el chat integrado de tu sitio (SgChat) si está conectado; si no, por email a los responsables del área del mensaje (o a la dirección de notificaciones si no hay responsables para esa área).' },
        ], ctx.data)}
      `,
    },
    {
      id: 'lead-notify',
      title: 'Aviso de leads entrantes (opcional)',
      intro: 'Activá el aviso cuando se captura un lead desde el formulario web de tu landing. Solo si lo querés; la captura de leads funciona igual sin él.',
      skippable: true,
      // CW-143: mismo patrón que inbound-notify (CW-140): campos declarados
      // además del render para que parseStepFields normalice el checkbox
      // desmarcado como false (no como ausencia de clave).
      fields: [
        { name: 'lead_notify_enabled', label: 'Avisarme cuando entra un lead', type: 'checkbox', placeholder: 'Aviso de leads entrantes' },
      ],
      render: (ctx: WizardStepContext) => `
        ${infoBox('tip', 'Totalmente opcional', 'Si no lo activás ahora, la captura web de leads queda como está. Podés prenderlo o apagarlo después desde Módulos.')}
        ${renderWizardFields([
          { name: 'lead_notify_enabled', label: 'Avisarme cuando entra un lead', type: 'checkbox', placeholder: 'Aviso de leads entrantes', help: 'Cuando el formulario web captura un lead y lo encola para el CRM, avisá primero por el chat integrado de tu sitio (SgChat) si está conectado; si no, por email a los responsables del área del lead (o a la dirección de notificaciones si no hay responsables para esa área).' },
        ], ctx.data)}
      `,
    },
    {
      id: 'lead-responsibles',
      title: 'Responsables de área de leads (opcional)',
      intro: 'Precargá quién recibe los avisos de leads y mensajes entrantes por email cuando el chat integrado de tu sitio no está conectado. Podés saltearlo y cargarlos después desde Responsables de área.',
      skippable: true,
      // CW-144: mismo patrón que lead-notify (CW-143): campos declarados
      // además del render para que parseStepFields normalice el checkbox
      // desmarcado como false (no como ausencia de clave). La ausencia del
      // paso en applyWizardSave significa "no tocar nada".
      fields: [
        { name: 'lead_responsibles_enabled', label: 'Precargar un responsable de área', type: 'checkbox', placeholder: 'Responsables de área de leads' },
        { name: 'responsible_name', label: 'Nombre del responsable', placeholder: 'Ej.: Ana Pérez' },
        { name: 'responsible_email', label: 'Email del responsable', type: 'email', placeholder: 'ana@comway.com.ar' },
        { name: 'responsible_area', label: 'Área', type: 'select', options: LEAD_AREAS.map(a => ({ value: a.id, label: a.label })) },
      ],
      render: (ctx: WizardStepContext) => `
        ${infoBox('tip', 'Totalmente opcional', 'Si no lo activás ahora, podés cargar responsables después desde /admin/responsibles. Sin responsables cargados, los avisos por email van a la dirección de notificaciones global.')}
        ${renderWizardFields([
          { name: 'lead_responsibles_enabled', label: 'Precargar un responsable de área', type: 'checkbox', placeholder: 'Responsables de área de leads', help: 'Con SgChat integrado el aviso va por el chat y no duplica por email. El email es solo el plan B: llega a los responsables activos del área del lead.' },
          { name: 'responsible_name', label: 'Nombre del responsable', placeholder: 'Ej.: Ana Pérez' },
          { name: 'responsible_email', label: 'Email del responsable', type: 'email', placeholder: 'ana@comway.com.ar' },
          { name: 'responsible_area', label: 'Área', type: 'select', options: LEAD_AREAS.map(a => ({ value: a.id, label: a.label })) },
        ], ctx.data)}
      `,
    },
    {
      id: 'home-agentico',
      title: 'Home agéntico (opcional)',
      intro: 'Activá el asistente de la portada: tarjetas de estado y un chat que responde con tus datos. Solo si lo querés; la portada funciona igual sin él.',
      skippable: true,
      // CW-138 (H5): opt-in del home agéntico en el first-run. Los campos se
      // declaran además del render para que parseStepFields normalice el
      // checkbox desmarcado como false (no como ausencia de clave).
      fields: [
        { name: 'home_agentico_enabled', label: 'Activar el home agéntico', type: 'checkbox', placeholder: 'Activar el home agéntico' },
        { name: 'home_brief_enabled', label: 'Brief de cada mañana', type: 'checkbox', placeholder: 'Generar un brief automático cada mañana (hora 8:00, configurable después)' },
      ],
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('home-agentico')}
        ${infoBox('tip', 'Totalmente opcional', 'Si no lo activás ahora, la portada queda como está. Podés prenderlo después desde este mismo asistente (Configuración general) o desde /admin/home.')}
        ${renderWizardFields([
          { name: 'home_agentico_enabled', label: 'Activar el home agéntico', type: 'checkbox', placeholder: 'Activar el home agéntico' },
          { name: 'home_brief_enabled', label: 'Brief de cada mañana', type: 'checkbox', placeholder: 'Generar un brief automático cada mañana (hora 8:00, configurable después)' },
        ], ctx.data)}
      `,
    },
    {
      id: 'users',
      title: 'Usuarios iniciales y roles',
      intro: 'Creá al menos un usuario administrador. Más adelante podés gestionar roles en /admin/users.',
      skippable: true,
      /**
       * Renders the initial users step, including a system roles explainer.
       *
       * @param ctx - Current wizard step context.
       * @returns HTML string for the users step.
       */
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Roles del sistema', `
          <ul>
            <li><strong>admin</strong>: acceso total a configuración, usuarios y conexiones.</li>
            <li><strong>editor</strong>: puede crear, revisar y publicar contenido.</li>
            <li><strong>advocate</strong>: solo participa en campañas de employee advocacy.</li>
          </ul>
          <p>Después del wizard, agregá más usuarios desde <a href="/admin/users">Usuarios</a>.</p>
        `)}
        ${infoBox('warning', 'Tu cuenta no se modifica', `
          <p>Estos datos <strong>crean un usuario nuevo</strong> y no cambian tu cuenta actual.
          Si dejás el usuario en blanco o igual al tuyo, no se crea ningún usuario nuevo.</p>
        `)}
        ${renderWizardFields([
          { name: 'admin_username', label: 'Nuevo usuario administrador (opcional)', placeholder: 'Dejalo vacío o igual al tuyo para no crear nada' },
          { name: 'admin_password', label: 'Contraseña del nuevo usuario', type: 'password', help: 'Obligatoria solo si pusiste un usuario nuevo distinto al tuyo (mínimo 12 caracteres).' },
          { name: 'admin_email', label: 'Email del administrador', type: 'email', placeholder: 'admin@ejemplo.com' },
          // Security option: require two-factor authentication for admin accounts.
          { name: 'enable_2fa', label: 'Requerir 2FA para administradores', type: 'checkbox', help: 'Recomendado para entornos de producción.' },
        ], ctx.data)}
      `,
    },
  ],
};
