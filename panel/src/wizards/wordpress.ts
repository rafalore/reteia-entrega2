/**
 * wordpress.ts - WordPress site connector wizard
 *
 * Walks administrators through registering a WordPress site using Application
 * Passwords, storing encrypted credentials, and setting default categories and
 * tags for drafts published from the review composer.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields, stepList } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * wordpressWizard - Wizard definition for the WordPress site connector.
 */
export const wordpressWizard: Wizard = {
  id: 'wordpress',
  title: 'Conectar sitio WordPress',
  description: 'Publicá borradores como posts de WordPress usando Application Passwords.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z"/><path d="M7 12h10"/><path d="M12 7v10"/></svg>',
  steps: [
    {
      id: 'intro',
      title: 'Requisitos previos',
      intro: 'Necesitás acceso de administrador al sitio WordPress.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Cómo obtener una Application Password', stepList([
          'Ingresá al escritorio de WordPress.',
          'Andá a Usuarios → Perfil.',
          'Desplazate hasta "Contraseñas de aplicación".',
          'Ingresá un nombre (ej: "Reteia") y copiá la contraseña generada.',
        ]))}
        <p style="margin-top:12px;">${officialLink('https://make.wordpress.org/core/2020/11/05/application-passwords-integration-guide/', 'Guía oficial de Application Passwords')}</p>
      `,
    },
    {
      id: 'site',
      title: 'Datos del sitio',
      intro: 'Completá la información básica del sitio.',
      fields: [
        {
          name: 'name',
          label: 'Nombre identificatorio',
          type: 'text',
          required: true,
          placeholder: 'Ej: Blog corporativo',
        },
        {
          name: 'url',
          label: 'URL del sitio',
          type: 'url',
          required: true,
          placeholder: 'https://miempresa.com',
          help: 'Debe incluir https:// y terminar sin barra final.',
        },
      ],
    },
    {
      id: 'credentials',
      title: 'Credenciales',
      intro: 'Ingresá el usuario y la Application Password generada en WordPress.',
      // CW-126: embedded tutorial explains how to generate the Application Password.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('wordpress')}
        ${renderWizardFields([
          {
            name: 'username',
            label: 'Usuario de WordPress',
            type: 'text',
            required: true,
            placeholder: 'admin',
            help: 'El usuario con el que entrás al escritorio de WordPress.',
          },
          {
            // WordPress Application Password; encrypted at rest before persistence.
            name: 'app_password',
            label: 'Application Password',
            type: 'password',
            required: true,
            placeholder: 'XXXX XXXX XXXX XXXX XXXX XXXX',
            help: 'La generás en Usuarios → Perfil → Contraseñas de aplicación (ver tutorial de arriba). Se cifra al guardarse.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'defaults',
      title: 'Categoría y tags por defecto',
      intro: 'Estos valores se usarán cuando publiques un borrador si no especificás otros.',
      fields: [
        {
          // Numeric WordPress category id applied when a draft has no category override.
          name: 'default_category',
          label: 'ID de categoría default',
          type: 'number',
          placeholder: '1',
          help: 'ID numérico de la categoría en WordPress: lo ves en Entradas → Categorías (al pasar el mouse sobre el nombre).',
        },
        {
          // Comma-separated numeric WordPress tag ids used as fallback for drafts.
          name: 'default_tags',
          label: 'Tags default (IDs separados por coma)',
          type: 'text',
          placeholder: '1, 2, 3',
          help: 'IDs numéricos de tags en WordPress: los ves en Entradas → Etiquetas (al pasar el mouse sobre el nombre).',
        },
      ],
    },
    {
      id: 'help',
      title: 'Documentación',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Listo para publicar', 'Al finalizar se creará el sitio y podrás publicar desde el composer de /admin/review.')}
        <p style="margin-top:12px;"><a href="/admin/help/wordpress-connector" target="_blank">Ver ayuda del panel →</a></p>
      `,
    },
  ],
};
