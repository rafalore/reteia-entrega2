/**
 * brand.ts - Brand configuration wizard
 *
 * Defines the "brand" wizard used during Reteia panel onboarding. It collects
 * logo, favicon, color palette, slogan and contact data, then renders a live
 * preview of how those brand choices will look in the panel, emails and
 * generated materials.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, renderWizardFields, placeholderScreenshot, codeBlock
} from '../wizard-framework';
import { escapeHtml } from '../views';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * brandWizard - Wizard definition for brand setup.
 *
 * Guides the user through identity assets, copy and a live preview step.
 * The resulting values are stored in the wizard data object and consumed
 * by the panel's theming, email and content-generation subsystems.
 */
export const brandWizard: Wizard = {
  id: 'brand',
  title: 'Configuración de marca',
  description: 'Definí el logo, colores, slogan y datos de contacto de tu marca. Previsualizá los cambios en tiempo real.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l9 4.9V17L12 22l-9-4.9V7z"/></svg>',
  steps: [
    {
      id: 'identity',
      title: 'Logo, favicon y colores',
      intro: 'Estos elementos se aplican en el panel, emails, imágenes generadas y sitios web desplegados.',
      /**
       * Renders the identity step fields for logo, favicon and palette.
       *
       * @param ctx - Current wizard step context.
       * @returns HTML string for the identity step.
       */
      render: (ctx: WizardStepContext) => {
        const d = ctx.data;
        // Apply the default brand palette when the user has not selected colors yet.
        const primary = String(d.primary_color || '#0ea5e9');
        const accent = String(d.accent_color || '#22d3ee');
        const logoPath = String(d.logo_path || '');
        const faviconPath = String(d.favicon_path || '');
        const logoPreview = logoPath
          ? `<div style="margin-top:6px;"><img src="${escapeHtml(logoPath)}" alt="Vista previa del logo" style="max-height:64px;max-width:240px;background:#fff;border:1px solid var(--border);border-radius:6px;padding:8px;"></div>`
          : '';
        const faviconPreview = faviconPath
          ? `<div style="margin-top:6px;"><img src="${escapeHtml(faviconPath)}" alt="Vista previa del favicon" width="32" height="32" style="image-rendering:pixelated;border:1px solid var(--border);border-radius:4px;"></div>`
          : '';
        return `
          ${serviceTutorialPanel('brand')}
          ${infoBox('tip', 'Formatos recomendados', 'Usá SVG o PNG con fondo transparente para el logo. El favicon debe ser cuadrado (al menos 32×32 px).')}
          ${renderWizardFields([
            { name: 'logo_path', label: 'Logo', type: 'text', placeholder: '/static/brand/logo.svg', help: 'Ruta pública del logo. Podés escribirla a mano o subir un archivo abajo.' },
          ], d)}
          <div class="field" style="margin-bottom:12px;">
            <label for="f_logo_upload">Subir logo</label>
            <input type="file" id="f_logo_upload" name="logo_upload" accept=".svg,.png,.webp,.jpg,.jpeg">
            <small>SVG, PNG, WebP o JPG. Máx. 2&nbsp;MB.</small>
            ${logoPreview}
          </div>
          ${renderWizardFields([
            { name: 'favicon_path', label: 'Favicon', type: 'text', placeholder: '/static/brand/favicon.ico', help: 'Ruta pública del favicon. Podés escribirla a mano o subir un archivo abajo.' },
          ], d)}
          <div class="field" style="margin-bottom:12px;">
            <label for="f_favicon_upload">Subir favicon</label>
            <input type="file" id="f_favicon_upload" name="favicon_upload" accept=".ico,.png,.svg,.webp,.jpg,.jpeg">
            <small>ICO, PNG, SVG, WebP o JPG. Máx. 2&nbsp;MB.</small>
            ${faviconPreview}
          </div>
          ${renderWizardFields([
            { name: 'primary_color', label: 'Color primario', type: 'color', value: primary },
            { name: 'secondary_color', label: 'Color secundario', type: 'color', value: String(d.secondary_color || '#1e293b') },
            { name: 'accent_color', label: 'Color de acento', type: 'color', value: accent },
            { name: 'text_color', label: 'Color de texto', type: 'color', value: String(d.text_color || '#f8fafc') },
            { name: 'muted_color', label: 'Color de texto secundario', type: 'color', value: String(d.muted_color || '#94a3b8') },
          ], d)}
          ${placeholderScreenshot('Panel con los colores seleccionados')}
        `;
      },
    },
    {
      id: 'copy',
      title: 'Slogan y datos de contacto',
      intro: 'Estos textos se usan en firmas de email, pies de página y prompts de generación de contenido.',
      fields: [
        { name: 'slogan', label: 'Slogan', placeholder: 'Tu eslogan corto y memorable' },
        { name: 'company_data', label: 'Datos de contacto / firma', type: 'textarea', placeholder: 'Dirección · Teléfono · Email · Web', help: 'Aparece en emails y documentos generados.' },
        { name: 'panel_title', label: 'Título del panel', placeholder: 'Panel de Acme' },
        { name: 'email_from_name', label: 'Nombre remitente de emails', placeholder: 'Acme' },
      ],
    },
    {
      id: 'preview',
      title: 'Vista previa en tiempo real',
      intro: 'Así se verá el panel y los materiales generados con tu marca.',
      skippable: true,
      /**
       * Renders a live preview of the configured brand colors and copy.
       *
       * User-supplied values are escaped before being injected into inline
       * styles and HTML to mitigate XSS when the preview is rendered.
       *
       * @param ctx - Current wizard step context.
       * @returns HTML string for the preview step.
       */
      render: (ctx: WizardStepContext) => {
        const d = ctx.data;
        // Escape user-provided values before injecting them into inline styles/HTML.
        const primary = escapeHtml(String(d.primary_color || '#0ea5e9'));
        const accent = escapeHtml(String(d.accent_color || '#22d3ee'));
        const text = escapeHtml(String(d.text_color || '#f8fafc'));
        const company = escapeHtml(String(d.company_name || 'Tu empresa'));
        const slogan = escapeHtml(String(d.slogan || 'Tu slogan aquí'));
        // Build the preview HTML; contact-data newlines become <br> after escaping.
        return `
          ${infoBox('info', 'Previsualización', 'Los cambios se aplicarán al guardar. Esta vista es una aproximación del resultado final.')}
          <div class="brand-preview" style="background:${primary};color:${text};padding:24px;border-radius:12px;margin-top:16px;">
            <h3 style="margin:0 0 8px;">${company}</h3>
            <p style="margin:0 0 16px;opacity:.9;">${slogan}</p>
            <button type="button" style="background:${accent};color:#000;border:none;padding:8px 16px;border-radius:6px;cursor:default;">Botón de ejemplo</button>
          </div>
          <div class="brand-preview-email" style="border:1px solid var(--border);border-radius:8px;padding:16px;margin-top:16px;">
            <p style="margin:0 0 4px;"><strong>Email de ejemplo</strong></p>
            <p style="margin:0;color:var(--muted);">Saludos,<br>${company}<br>${escapeHtml(String(d.company_data || 'Datos de contacto')).replace(/\n/g, '<br>')}</p>
          </div>
        `;
      },
    },
  ],
};
