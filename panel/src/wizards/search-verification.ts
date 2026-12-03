/**
 * search-verification.ts - Google Search Console / Bing verification wizard
 *
 * Guides administrators through proving ownership of a domain so that Reteia
 * can later submit sitemaps and read search analytics. The verification token
 * always comes FROM the search engine (Search Console / Bing Webmaster Tools
 * generate it when the property is added); this wizard collects that token,
 * creates the local record and prints the exact DNS TXT record or HTML file
 * to publish. It does not perform live provider API calls because confirming
 * ownership requires clicking "Verify" in the search engine's own console.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, codeBlock, stepList, renderWizardFields
} from '../wizard-framework';
import { escapeHtml } from '../views';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * searchVerificationWizard - Guided domain ownership verification.
 */
export const searchVerificationWizard: Wizard = {
  id: 'search-verification',
  title: 'Verificar dominio en buscadores',
  description: 'Configurá la verificación de propiedad para Google Search Console y Bing Webmaster Tools.',
  doneUrl: '/admin/search-verification',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/><path d="M11 8v6"/><path d="M8 11h6"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Qué vas a verificar?',
      intro: 'La verificación de dominio permite que Reteia vincule analytics de búsqueda y envíe sitemaps.',
      render: () => `
        ${infoBox('info', 'Pasos generales', `
          <ol class="wizard-step-instructions">
            <li>Elegí el buscador (Google Search Console o Bing Webmaster Tools).</li>
            <li>Elegí el método: <strong>registro DNS TXT</strong> o <strong>archivo HTML</strong> en la raíz del sitio.</li>
            <li>Copiá el token de verificación que te da el buscador al agregar la propiedad.</li>
            <li>Publicá el registro TXT en tu DNS (o subí el archivo HTML) y confirmá la propiedad desde la consola del buscador.</li>
          </ol>
        `)}
        ${infoBox('warning', 'El token lo genera el buscador, no el panel', 'Google y Bing comparan lo que publicás en tu DNS contra el token que ellos registraron. Por eso el token siempre se copia de la consola del buscador y el paso final (clic en «Verificar») se hace en Search Console o Bing Webmaster Tools.')}
      `,
    },
    {
      id: 'provider',
      title: 'Buscador y dominio',
      intro: 'Indicá el dominio raíz que querés verificar.',
      fields: [
        {
          name: 'provider',
          label: 'Buscador',
          type: 'select',
          required: true,
          value: 'google',
          options: [
            { value: 'google', label: 'Google Search Console' },
            { value: 'bing', label: 'Bing Webmaster Tools' },
          ],
        },
        {
          name: 'domain',
          label: 'Dominio raíz',
          type: 'text',
          required: true,
          placeholder: 'example.com',
          help: 'Sin https:// ni paths. Ejemplo: reteia.com',
        },
      ],
    },
    {
      id: 'method',
      title: 'Método de verificación',
      intro: 'Elegí la forma más cómoda para tu infraestructura.',
      render: (ctx: WizardStepContext) => {
        const isGoogle = String(ctx.data.provider || 'google') !== 'bing';
        return `
          ${renderWizardFields([
            {
              name: 'method',
              label: 'Método',
              type: 'select',
              required: true,
              value: 'dns',
              options: [
                { value: 'dns', label: 'Registro DNS TXT (recomendado)' },
                { value: 'html', label: 'Archivo HTML en la raíz' },
              ],
            },
          ], ctx.data)}
          ${infoBox('warning', 'El token lo da el buscador, no el panel',
            `Para demostrar que el dominio es tuyo, ${isGoogle ? 'Google Search Console' : 'Bing Webmaster Tools'} te da un token único al agregar la propiedad. En el paso siguiente vas a pegar ese token acá: el panel no puede inventarlo porque ${isGoogle ? 'Google' : 'Bing'} compara el valor publicado contra el que tiene registrado.`)}
          <div style="margin-top:12px;">
            ${officialLink(isGoogle ? 'https://search.google.com/search-console' : 'https://www.bing.com/webmasters', isGoogle ? 'Abrir Google Search Console' : 'Abrir Bing Webmaster Tools')}
            ${officialLink(isGoogle ? 'https://support.google.com/webmasters/answer/9008080' : 'https://www.bing.com/webmasters/help/add-and-verify-site-12a7a194', 'Cómo verifica la propiedad (documentación oficial)')}
          </div>
        `;
      },
    },
    {
      id: 'token',
      title: 'Token de verificación',
      intro: 'Pegá el token que te dio el buscador. Sin ese token no hay verificación posible.',
      render: (ctx: WizardStepContext) => {
        const isGoogle = String(ctx.data.provider || 'google') !== 'bing';
        const domain = String(ctx.data.domain || 'tu-dominio.com');
        return `
          ${serviceTutorialPanel('search-verification')}
          ${infoBox('info', isGoogle ? '¿De dónde saco el token de Google?' : '¿De dónde saco el token de Bing?', stepList(isGoogle ? [
            `Abrí <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer"><strong>Google Search Console</strong></a> con la misma cuenta de Google que usás para Analytics.`,
            `Hacé clic en «Agregar propiedad», elegí el tipo <strong>Dominio</strong> (cubre con y sin www) e ingresá <strong>${escapeHtml(domain)}</strong>.`,
            'Google te muestra un registro TXT para crear en tu DNS: copiá el <strong>valor completo</strong>, que empieza con <code>google-site-verification=</code> seguido de un código.',
            `Si la propiedad ya existe en Search Console, el token está en Configuración → Verificación de la propiedad (sección de ${escapeHtml(domain)}).`,
          ] : [
            'Abrí <a href="https://www.bing.com/webmasters" target="_blank" rel="noopener noreferrer"><strong>Bing Webmaster Tools</strong></a> con tu cuenta Microsoft.',
            `Hacé clic en «Agregar un sitio» e ingresá <strong>${escapeHtml(domain)}</strong>.`,
            'Bing te ofrece verificación por XML (BingSiteAuth.xml), meta tag o DNS TXT: copiá el valor de verificación que te muestre.',
            'Si el sitio ya está agregado, encontrás el token en Configuración del sitio → Verificación de la propiedad.',
          ]))}
          ${renderWizardFields([
            {
              name: 'custom_token',
              label: 'Token de verificación',
              type: 'textarea' as const,
              rows: 3,
              required: true,
              placeholder: isGoogle ? 'google-site-verification=xxxxxxxxxxxx' : 'Valor de verificación que te dio Bing',
              help: 'Copialo tal cual te lo muestra la consola del buscador, sin espacios de más ni comillas.',
            },
          ], ctx.data)}
        `;
      },
    },
    {
      id: 'instructions',
      title: 'Publicá la verificación',
      skippable: true,
      render: (ctx: WizardStepContext) => {
        const method = String(ctx.data.method || 'dns');
        const provider = String(ctx.data.provider || 'google');
        const domain = String(ctx.data.domain || 'example.com');
        const token = String(ctx.data.custom_token || '').trim() || '(falta el token: volvé al paso «Token de verificación»)';
        return `
          ${infoBox('info', 'Próximos pasos', `
            <ul class="wizard-step-instructions">
              <li>Guardá el asistente para crear el registro en Reteia.</li>
              <li>Publicá la verificación en <strong>${escapeHtml(domain)}</strong> con el token que copiaste de la consola.</li>
              <li>Entrá a la consola de ${provider === 'bing' ? 'Bing Webmaster Tools' : 'Google Search Console'} y hacé clic en <strong>«Verificar»</strong>: es el buscador quien confirma la propiedad.</li>
            <li>Volvé al panel y marcá el dominio como verificado cuando el buscador lo haya aceptado.</li>
            </ul>
          `)}
          ${method === 'dns'
            ? `<h4>Registro DNS TXT</h4><p>Tipo: <strong>TXT</strong> · Host/Nombre: <strong>@</strong> (o el dominio raíz) · Valor: el token completo de abajo.</p>${codeBlock(token, 'txt')}`
            : `<h4>Archivo HTML</h4><p>Nombre recomendado: <strong>${provider === 'bing' ? 'BingSiteAuth.xml' : 'google' + (String(ctx.data.custom_token || '').trim() ? '.html' : '')}</strong></p>${codeBlock(token, 'html')}`}
          ${officialLink(provider === 'bing' ? 'https://www.bing.com/webmasters/help/add-and-verify-site-12a7a194' : 'https://support.google.com/webmasters/answer/9008080', 'Ver documentación oficial')}
        `;
      },
    },
    {
      id: 'finish',
      title: 'Guardar y continuar',
      intro: 'Finalizá para crear la verificación en el panel.',
      render: () => `
        ${infoBox('success', 'Listo para guardar', 'Al hacer clic en "Guardar y finalizar" se creará el registro local con el token que copiaste de la consola del buscador. Luego podés administrarlo desde /admin/search-verification.')}
        ${stepList([
          'Publicá el registro TXT en tu DNS (o subí el archivo HTML) con el token del buscador.',
          'En la consola del buscador hacé clic en «Verificar» y esperá la confirmación.',
          'Volvé al panel y marcá el dominio como verificado cuando esté listo.',
        ])}
      `,
    },
  ],
};
