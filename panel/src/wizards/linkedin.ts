/**
 * linkedin.ts - LinkedIn integration wizard
 *
 * Defines the guided setup flow for connecting LinkedIn personal profiles,
 * company pages or community APIs to the Reteia panel. It gathers OAuth
 * credentials and distinguishes the three callback URLs supported by LinkedIn.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, redirectUrlBox, placeholderScreenshot, stepList
} from '../wizard-framework';
import { getLinkedInAppConfig, getLinkedInRedirectUri, type LinkedInAccountType } from '../linkedin';
import { credentialTutorialPanel } from './credential-tutorials';

/**
 * renderLinkedInAppForm - One independent credentials form per account type.
 *
 * Each type has its own Client ID/Secret pair saved in app_settings, so the
 * forms post separately to /admin/settings/linkedin/app and never overwrite
 * each other. Blank secret means "keep the stored one". The optional
 * `returnTo` adds a hidden `return_to` field so the POST redirects back to
 * the standalone settings page instead of the wizard.
 */
export function renderLinkedInAppForm(type: LinkedInAccountType, title: string, returnTo?: string): string {
  const cfg = getLinkedInAppConfig(type);
  const configured = !!(cfg.clientId && cfg.clientSecret);
  return `
    <div class="card" style="margin-top: 16px;">
      <h3>${title}</h3>
      <p style="color: var(--muted); font-size: 0.9rem;">
        App configurada: <strong>${configured ? 'Sí' : 'No'}</strong>
        ${configured ? `· Client ID: <code>${cfg.clientId.slice(0, 8)}</code>…` : '· completá el Client ID y el Client Secret de tu app de LinkedIn Developers.'}
      </p>
      <form method="POST" action="/admin/settings/linkedin/app" style="display: grid; gap: 10px; max-width: 560px;">
        <input type="hidden" name="type" value="${type}">
        ${returnTo ? `<input type="hidden" name="return_to" value="${returnTo}">` : ''}
        <label style="display: grid; gap: 4px;">
          <span>Client ID</span>
          <input type="text" name="client_id" autocomplete="off" placeholder="Dejalo vacío para no cambiarlo">
        </label>
        <label style="display: grid; gap: 4px;">
          <span>Client Secret</span>
          <input type="password" name="client_secret" autocomplete="new-password" placeholder="Dejalo vacío para no cambiarlo">
        </label>
        <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
          <button type="submit" class="secondary">Guardar</button>
          <a href="/admin/linkedin/connect/${type}"><button type="button" class="secondary">Conectar cuenta</button></a>
        </div>
      </form>
      ${redirectUrlBox(getLinkedInRedirectUri(type), 'Redirect URI a registrar en la app')}
    </div>
  `;
}

/**
 * linkedinWizard - Guided setup for connecting LinkedIn to the panel.
 *
 * Guides administrators through LinkedIn app creation, exposes the three
 * redirect URLs required for personal profiles, company pages and community
 * access, and collects the corresponding Client ID, Secret and tokens.
 */
export const linkedinWizard: Wizard = {
  id: 'linkedin',
  title: 'Conectar LinkedIn',
  description: 'Publicá en perfiles personales, páginas de empresa y comunidades de LinkedIn.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar LinkedIn?',
      intro: 'LinkedIn es la red clave para contenido B2B, employer branding y liderazgo de opinión.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá automáticamente en tu perfil, página de empresa o comunidad.</li>
            <li>Sincronizá analytics (reacciones, comentarios, impresiones).</li>
            <li>Gestioná múltiples cuentas desde un solo lugar.</li>
          </ul>
        `)}
        ${officialLink('https://www.linkedin.com/developers/', 'LinkedIn Developers')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app de desarrollador',
      intro: 'Necesitás una app en LinkedIn Developers para obtener Client ID y Client Secret.',
      // LinkedIn requires a separate OAuth callback route for each target surface.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://www.linkedin.com/developers/apps" target="_blank">LinkedIn Developers</a> y creá una nueva app.',
          'Completá el nombre, la página de LinkedIn asociada y el logo.',
          'En la sección <strong>Auth</strong>, agregá las redirect URLs exactas de abajo.',
          'Copiá el <strong>Client ID</strong> y el <strong>Client Secret</strong>.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/linkedin/callback`, 'Perfil personal')}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/linkedin/page-callback`, 'Página de empresa')}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/linkedin/community-callback`, 'Community API')}
        ${placeholderScreenshot('Pantalla de autenticación de LinkedIn')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y scopes',
      intro: 'Configurá las credenciales de cada app de LinkedIn Developers. Cada tipo de cuenta tiene su propio formulario: guardar uno no pisa los demás.',
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('linkedin')}
        ${infoBox('info', 'Una o dos apps de LinkedIn Developers', `
          El <strong>perfil personal</strong> y la <strong>página de empresa</strong> pueden compartir la misma app de LinkedIn Developers (con los productos «Sign In with LinkedIn using OpenID Connect» y «Share on LinkedIn»): si usás una sola app, cargá los mismos Client ID/Secret en los dos formularios de abajo.
          La <strong>Community API</strong> requiere una app propia: LinkedIn exige que «Community Management API» sea el único producto de la app.
        `)}
        ${infoBox('warning', 'Scopes necesarios', 'openid, profile, w_member_social, r_basicprofile, r_organization_social, w_organization_social, r_organization_admin (según tipo de cuenta).')}
        ${renderLinkedInAppForm('personal', 'Perfil personal')}
        ${renderLinkedInAppForm('page', 'Página de empresa')}
        ${renderLinkedInAppForm('community', 'Community API (app dedicada)')}
      `,
    },
    {
      id: 'cw122-newsletters',
      title: 'Newsletters con aprobación humana (CW-122, opt-in)',
      intro: 'Publicá ediciones de newsletter como posts ARTICLE con aprobación humana (HITL) en la bandeja.',
      render: () => `
        ${infoBox('warning', 'Publica tras aprobación humana', 'requestLinkedInNewsletterApproval() encola una edición en la bandeja como ítem de revisión; nunca publica solo. Recién al aprobarlo, publishApprovedLinkedInNewsletter() la publica como post ARTICLE (shareMediaCategory ARTICLE) con el título y el cuerpo, y un enlace opcional (article_url).')}
        ${infoBox('info', 'Limitación del proveedor', 'LinkedIn no expone API pública para mensajes directos (DMs): es una restricción de LinkedIn (partner-only), no una función pendiente del panel. Las newsletters se publican como posts de la persona o la página, no como envío por mensaje privado.')}
        <p>El módulo <code>linkedin_newsletters</code> viene apagado: activalo desde <strong>Módulos → Redes</strong>.</p>
        ${officialLink('https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin', 'Guía de Share on LinkedIn')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que la conexión con LinkedIn funcione correctamente.',
      skippable: true,
      render: () => {
        const types: Array<{ type: LinkedInAccountType; title: string }> = [
          { type: 'personal', title: 'Perfil personal' },
          { type: 'page', title: 'Página de empresa' },
          { type: 'community', title: 'Community API' },
        ];
        // Server-side snapshot of which apps have credentials; secrets never
        // reach the HTML, only a boolean per type.
        const rows = types.map(({ type, title }) => {
          const cfg = getLinkedInAppConfig(type);
          const configured = Boolean(cfg.clientId && cfg.clientSecret);
          return `
            <tr data-type="${type}">
              <td>${title}</td>
              <td data-role="li-configured">${configured ? 'Sí' : 'No'}</td>
              <td data-role="li-result">—</td>
            </tr>`;
        }).join('');
        return `
          <table class="wizard-li-test-table" style="width:100%; border-collapse:collapse; margin-top:8px;">
            <thead>
              <tr><th style="text-align:left;">Tipo de cuenta</th><th style="text-align:left;">App configurada</th><th style="text-align:left;">Resultado del test</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
          <div class="wizard-li-test" style="margin-top:12px;">
            <button type="button" class="btn btn-secondary" data-action="test-linkedin">Probar conexión ahora</button>
            <div data-role="li-test-result" style="margin-top:10px"></div>
          </div>
          <script>
          (() => {
            const btn = document.querySelector('[data-action="test-linkedin"]');
            if (!btn) return;
            const csrfMatch = document.cookie.match(/csrf_token=([^;]+)/);
            const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : '';
            btn.addEventListener('click', async () => {
              const out = document.querySelector('[data-role="li-test-result"]');
              out.innerHTML = '<em>Probando conexión con LinkedIn…</em>';
              btn.disabled = true;
              try {
                const res = await fetch('/admin/settings/test-linkedin', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'x-csrf-token': csrfToken },
                  body: JSON.stringify({})
                });
                const data = await res.json();
                const results = (data && data.results) || [];
                for (const r of results) {
                  const row = document.querySelector('tr[data-type="' + r.type + '"]');
                  if (!row) continue;
                  row.querySelector('[data-role="li-configured"]').textContent = r.configured ? 'Sí' : 'No';
                  row.querySelector('[data-role="li-result"]').innerHTML = !r.configured
                    ? 'Sin app configurada'
                    : r.success
                      ? '<span style="color:#16a34a;">OK</span>'
                      : '<span style="color:#d97706;" title="' + String(r.error || '').replace(/"/g, '&quot;') + '">Error</span>';
                }
                const anyOk = results.some((r) => r.configured && r.success);
                const noneConfigured = results.length && results.every((r) => !r.configured);
                out.innerHTML = anyOk
                  ? '<div class="info-box info-box-success"><strong>Conexión OK</strong><div>Al menos una app de LinkedIn respondió correctamente.</div></div>'
                  : noneConfigured
                    ? '<div class="info-box info-box-warning"><strong>Sin apps configuradas</strong><div>Ningún tipo de cuenta tiene Client ID y Client Secret guardados. Volvé al paso «Credenciales y scopes» y guardá.</div></div>'
                    : '<div class="info-box info-box-warning"><strong>No se pudo conectar</strong><div>Revisá los detalles por tipo de cuenta en la tabla y los mensajes de error.</div></div>';
              } catch (e) {
                out.innerHTML = '<div class="info-box info-box-warning"><strong>No se pudo probar</strong><div>' + e.message + '</div></div>';
              }
              btn.disabled = false;
            });
          })();
          </script>
          ${infoBox('info', 'Qué hace el test', 'El panel prueba la app de cada tipo de cuenta (perfil, página, community) con los Client ID/Secret guardados en <code>app_settings</code>. No publica nada: solo verifica que OAuth responda.')}
          ${infoBox('tip', 'Productos de LinkedIn', 'Para publicar en páginas de empresa es posible que necesites solicitar productos de API adicionales en la app.')}
          ${officialLink('https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin', 'Guía de Share on LinkedIn')}
        `;
      },
    },
    {
      id: 'novedades',
      title: 'Novedades de la integración',
      intro: 'Versionado de la API, videos con atribución y bandeja de comentarios.',
      render: () => `
        ${infoBox('info', 'Versión de API 202609', 'El panel usa el header LinkedIn-Version 202609 en todas las llamadas (publicación y analytics), la versión vigente soportada por LinkedIn. Las versiones anteriores quedan fuera de soporte con el tiempo; no hace falta configurar nada.')}
        ${infoBox('tip', 'Videos con atribución', 'Si publicás videos generados con IA, activá el módulo "Videos con atribución en LinkedIn" desde Módulos: el panel sube el video y adjunta la plantilla de origen y el enlace de referencia al post. Viene apagado por defecto.')}
        ${infoBox('tip', 'Bandeja de comentarios', 'Desde Cuentas → "Comentarios de posts" podés leer, responder u ocultar los comentarios de cualquier post. Cada acción la confirmás vos: nada se envía automáticamente.')}
      `,
    },
  ],
};
