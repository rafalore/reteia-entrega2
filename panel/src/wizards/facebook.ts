/**
 * facebook.ts - Facebook integration configuration wizard
 *
 * Guides administrators through connecting a Meta for Developers app to the Reteia
 * panel. It collects App ID, App Secret, and access token, explains the required
 * OAuth redirect URI, and provides a connection test step before enabling automated
 * posting to Facebook pages.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, redirectUrlBox, placeholderScreenshot, stepList
} from '../wizard-framework';
import { credentialTutorialPanel } from './credential-tutorials';

/**
 * facebookWizard - Interactive wizard for Facebook Graph API integration.
 * @returns Wizard object consumed by the wizard framework to render the Facebook setup UI.
 */
export const facebookWizard: Wizard = {
  id: 'facebook',
  title: 'Conectar Facebook',
  description: 'Publicá y gestioná contenido en páginas de Facebook desde el panel.',
  icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
  steps: [
    {
      id: 'why',
      title: '¿Por qué conectar Facebook?',
      intro: 'Facebook permite llegar a una audiencia amplia y gestionar la presencia de marca de forma centralizada.',
      render: () => `
        ${infoBox('info', 'Beneficios', `
          <ul>
            <li>Publicá automáticamente en páginas de Facebook conectadas.</li>
            <li>Programá contenido y visualizá métricas básicas de alcance e interacción.</li>
            <li>Gestioná múltiples páginas desde un solo lugar.</li>
          </ul>
        `)}
        ${officialLink('https://developers.facebook.com/docs/graph-api/', 'Documentación oficial de la Graph API')}
      `,
    },
    {
      id: 'app',
      title: 'Crear app y obtener credenciales',
      intro: 'Necesitás una app en Meta for Developers para obtener App ID y App Secret.',
      // Display the exact OAuth redirect URI that must be registered in the Meta app settings.
      render: (ctx: WizardStepContext) => `
        ${stepList([
          'Ingresá a <a href="https://developers.facebook.com/apps/" target="_blank">Meta for Developers</a> y creá una nueva app.',
          'Seleccioná el tipo de app <strong>Negocios</strong> o <strong>Otros</strong> según tu caso.',
          'En la configuración del producto <strong>Facebook Login</strong>, agregá la redirect URI exacta de abajo.',
          'Copiá el <strong>App ID</strong> y el <strong>App Secret</strong> desde el panel de la app.',
        ])}
        ${redirectUrlBox(`${ctx.panelUrl}/admin/facebook/callback`, 'Redirect URI de Facebook Login')}
        ${placeholderScreenshot('Pantalla de configuración de la app en Meta for Developers')}
        ${officialLink('https://developers.facebook.com/docs/facebook-login/', 'Guía de Facebook Login')}
      `,
    },
    {
      id: 'credentials',
      title: 'Credenciales y permisos',
      intro: 'Pegá los valores obtenidos en la app de Meta for Developers.',
      // Warn that page-level permissions require Meta app review for non-admin users.
      render: (ctx: WizardStepContext) => `
        ${credentialTutorialPanel('meta')}
        ${infoBox('warning', 'Permisos necesarios', 'pages_manage_posts, pages_read_engagement, pages_show_list, publish_video, email, public_profile. Los permisos de página requieren que la app pase app review para usuarios ajenos a los administradores de la app.')}
        ${renderWizardFields([
          { name: 'client_id', label: 'App ID', required: true, help: 'Lo copiás de Meta for Developers → tu app → Configuración básica (ver el tutorial de arriba).' },
          { name: 'client_secret', label: 'App Secret', type: 'password', required: true, help: 'App Secret → botón Mostrar, en la misma pantalla de la app. Se cifra al guardarse.' },
          { name: 'access_token', label: 'Access token (User o Page)', type: 'password', help: 'Opcional si completás el flujo OAuth desde el panel.' },
        ], ctx.data)}
        ${officialLink('https://developers.facebook.com/docs/facebook-login/access-tokens/', 'Tipos de access tokens')}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el panel pueda comunicarse con la Graph API de Facebook.',
      // Connection validation is optional; administrators may finish setup and test later.
      skippable: true,
      render: (ctx: WizardStepContext) => {
        const hasClientId = Boolean(String(ctx.data.client_id ?? '').trim());
        const hasClientSecret = Boolean(String(ctx.data.client_secret ?? '').trim());
        // The credentials live in wizard_progress from the 'credentials' step;
        // they are never re-rendered into this page (no secret leaks into HTML).
        const credentialsReady = hasClientId && hasClientSecret;
        return `
          ${credentialsReady
            ? infoBox('info', 'Credenciales detectadas', 'El panel tiene guardados el App ID y el App Secret de los pasos anteriores. El test usa esos valores guardados: no hace falta cargarlos de nuevo.')
            : infoBox('warning', 'Faltan credenciales', 'Todavía no guardaste el App ID y el App Secret. Volvé al paso «Credenciales y permisos», cargalos y guardá antes de probar.')}
          <div class="wizard-fb-test">
            <button type="button" class="btn btn-secondary" data-action="test-facebook" ${credentialsReady ? '' : 'disabled'}>Probar conexión ahora</button>
            <div data-role="fb-test-result" style="margin-top:10px"></div>
          </div>
          <script>
          (() => {
            const btn = document.querySelector('[data-action="test-facebook"]');
            if (!btn) return;
            const csrfMatch = document.cookie.match(/csrf_token=([^;]+)/);
            const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : '';
            btn.addEventListener('click', async () => {
              const out = document.querySelector('[data-role="fb-test-result"]');
              out.innerHTML = '<em>Probando conexión con la Graph API…</em>';
              btn.disabled = true;
              try {
                const res = await fetch('/admin/settings/test-facebook', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'x-csrf-token': csrfToken },
                  body: JSON.stringify({})
                });
                const data = await res.json();
                out.innerHTML = data.success
                  ? '<div class="info-box info-box-success"><strong>Conexión OK</strong><div>' + String(data.message || 'La app respondió correctamente.') + '</div></div>'
                  : '<div class="info-box info-box-warning"><strong>No se pudo conectar</strong><div>' + String(data.error || 'Error desconocido') + '</div></div>';
              } catch (e) {
                out.innerHTML = '<div class="info-box info-box-warning"><strong>No se pudo probar</strong><div>' + e.message + '</div></div>';
              }
              btn.disabled = false;
            });
          })();
          </script>
          ${infoBox('info', 'Qué hace el test', 'El panel consulta la Graph API con el App ID y el App Secret guardados para verificar que la app exista y responda. No publica nada.')}
          ${infoBox('tip', 'Test de publicación', 'Para probar la publicación real en una página, conectá la cuenta desde <a href="/admin/facebook">Cuentas → Facebook</a> y usá el test por cuenta que está en esa pantalla.')}
          ${officialLink('https://developers.facebook.com/docs/permissions-reference/', 'Referencia de permisos de Facebook')}
        `;
      },
    },
  ],
};
