/**
 * grammar.ts - Grammar checker configuration wizard
 *
 * Configures the self-hosted LanguageTool instance, Ollama and cloud fallbacks,
 * default language, and automatic checking inside the WYSIWYG editor used by
 * the content composer.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox, officialLink, renderWizardFields } from '../wizard-framework';
import { escapeHtml } from '../views';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * grammarWizard - Wizard definition for the grammar checker configuration.
 */
export const grammarWizard: Wizard = {
  id: 'grammar',
  title: 'Configuración del corrector gramatical',
  description: 'Configurá LanguageTool self-hosted, fallbacks y comportamiento del corrector.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h3"/><path d="M20 7V4h-3"/><path d="M4 17v3h3"/><path d="M20 17v3h-3"/><path d="M9 9h6v6H9z"/></svg>',
  steps: [
    {
      id: 'intro',
      title: '¿Cómo funciona?',
      intro: 'El corrector usa LanguageTool self-hosted como primario y puede caer a Ollama o LanguageTool cloud.',
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Estrategia', `
          <ul style="margin:8px 0 0 18px">
            <li><strong>Primario:</strong> LanguageTool (servicio público o propio).</li>
            <li><strong>Fallback Ollama:</strong> usa un modelo local si el primario falla.</li>
            <li><strong>Fallback cloud:</strong> usa api.languagetool.org si todo lo demás falla.</li>
          </ul>
        `)}
      `,
    },
    {
      id: 'primary',
      title: 'LanguageTool primario',
      intro: 'Configurá el endpoint principal.',
      // CW-126: embedded tutorial explains the hosted vs self-hosted options.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('languagetool')}
        ${renderWizardFields([
          {
            // Primary LanguageTool endpoint; defaults to the free public API so
            // the checker works with zero setup (see CW backlog: grammar help fix).
            name: 'languagetool_url',
            label: 'Endpoint (opcional)',
            type: 'url',
            value: 'https://api.languagetool.org/api/v2/check',
            help: 'Opcional: con el valor por defecto usa el servicio público gratis (con límites); si tenés cuenta premium en languagetool.org cargá también la API key de abajo (más volumen); si tenés LanguageTool propio, poné acá su URL /v2/check (p. ej. http://localhost:8081/v2/check).',
          },
          {
            // Optional API key; encrypted at rest by the backend settings service.
            name: 'languagetool_api_key',
            label: 'API key (opcional)',
            type: 'password',
            placeholder: 'Dejar en blanco si no requiere auth',
            help: 'Solo si tenés cuenta premium en languagetool.org. Se cifra antes de guardarse.',
          },
        ], ctx.data)}
      `,
    },
    {
      id: 'fallbacks',
      title: 'Fallbacks',
      intro: 'Activá y configurá los motores de respaldo. Todo es opcional: con los valores por defecto el corrector funciona igual.',
      // Fields stay declared (in addition to the custom render) so the wizard
      // POST parses them; same pattern as general.ts / home-agentico.ts.
      fields: [
        {
          name: 'ollama_url',
          label: 'URL de Ollama',
          type: 'url',
          value: 'http://localhost:11434',
        },
        {
          name: 'ollama_model',
          label: 'Modelo Ollama',
          type: 'text',
          value: 'comway-default',
        },
        {
          name: 'ollama_fallback',
          label: 'Usar Ollama como fallback',
          type: 'checkbox',
          value: true,
        },
        {
          // Public LanguageTool cloud fallback used when both local options fail.
          name: 'cloud_url',
          label: 'Endpoint cloud',
          type: 'url',
          value: 'https://api.languagetool.org/api/v2/check',
        },
        {
          // Cloud API key; encrypted at rest before persistence.
          name: 'cloud_api_key',
          label: 'API key cloud (opcional)',
          type: 'password',
        },
        {
          name: 'cloud_fallback',
          label: 'Usar cloud como fallback',
          type: 'checkbox',
          value: true,
        },
      ],
      render: (ctx: WizardStepContext) => {
        // Model list comes from the panel's Ollama probe endpoint (same one the
        // LLM wizard uses); the select is populated on demand by the button.
        const modelValue = escapeHtml(String(ctx.data.ollama_model || 'comway-default'));
        return `
          ${renderWizardFields([
            {
              name: 'ollama_url',
              label: 'URL de Ollama',
              type: 'url',
              value: 'http://localhost:11434',
              help: 'Déjala así si Ollama corre en este mismo servidor; si está en otra máquina, poné su IP y puerto.',
            },
          ], ctx.data)}
          <div class="form-group field-type-select">
            <label for="field-ollama_model">Modelo Ollama</label>
            <select id="field-ollama_model" name="ollama_model">
              <option value="${modelValue}" selected>${modelValue}</option>
            </select>
            <p class="field-help">Elegí uno de los modelos instalados en tu Ollama (botón de abajo) o dejá el valor por defecto.</p>
          </div>
          <div class="wizard-ollama-models">
            <button type="button" class="btn btn-secondary" data-action="load-ollama-models">Cargar modelos disponibles</button>
            <div data-role="ollama-models-status" style="margin-top:8px"></div>
          </div>
          ${renderWizardFields([
            {
              name: 'ollama_fallback',
              label: 'Usar Ollama como fallback',
              type: 'checkbox',
              value: true,
              placeholder: 'Usar Ollama como fallback',
              help: 'Si el corrector principal falla, revisa con un modelo local de Ollama.',
            },
            {
              // Public LanguageTool cloud fallback used when both local options fail.
              name: 'cloud_url',
              label: 'Endpoint cloud',
              type: 'url',
              value: 'https://api.languagetool.org/api/v2/check',
              help: 'Dejá el valor por defecto para usar el servicio público de LanguageTool.',
            },
            {
              // Cloud API key; encrypted at rest before persistence.
              name: 'cloud_api_key',
              label: 'API key cloud (opcional)',
              type: 'password',
              help: 'Opcional: sin key funciona con límites gratuitos; con la key de tu cuenta de languagetool.org sube el volumen permitido. Se cifra antes de guardarse.',
            },
            {
              name: 'cloud_fallback',
              label: 'Usar cloud como fallback',
              type: 'checkbox',
              value: true,
              placeholder: 'Usar cloud como fallback',
              help: 'Último recurso: si nada más responde, revisa con la nube pública de LanguageTool.',
            },
          ], ctx.data)}
          <script>
          (() => {
            const root = document.querySelector('.wizard-ollama-models');
            if (!root) return;
            root.querySelector('[data-action="load-ollama-models"]').addEventListener('click', async () => {
              const status = root.querySelector('[data-role="ollama-models-status"]');
              const select = document.getElementById('field-ollama_model');
              const urlInput = document.querySelector('[name="ollama_url"]');
              if (!select) return;
              const current = select.value;
              status.innerHTML = '<em>Buscando modelos en tu Ollama…</em>';
              try {
                const q = new URLSearchParams({ provider: 'ollama', endpoint: urlInput ? urlInput.value.trim() : '' });
                const res = await fetch('/admin/settings/models?' + q.toString(), { headers: { 'Accept': 'application/json' } });
                const data = await res.json();
                if (data.success && data.models && data.models.length) {
                  const models = data.models.includes(current) ? data.models : [current].concat(data.models);
                  select.innerHTML = models.map((m) => '<option value="' + m.replace(/"/g, '&quot;') + '"' + (m === current ? ' selected' : '') + '>' + m + '</option>').join('');
                  status.innerHTML = '<em>' + data.models.length + ' modelos encontrados. Elegí uno de la lista.</em>';
                } else {
                  status.innerHTML = '<em>No se pudieron listar modelos: ' + String(data.error || 'Ollama no respondió') + '. Revisá la URL de Ollama o dejá el modelo por defecto.</em>';
                }
              } catch (e) {
                status.innerHTML = '<em>No se pudo consultar a Ollama: ' + e.message + '</em>';
              }
            });
          })();
          </script>
        `;
      },
    },
    {
      id: 'behavior',
      title: 'Comportamiento',
      intro: 'Definí el idioma y la revisión automática.',
      fields: [
        {
          // Default proofreading language when the editor does not supply one.
          name: 'language',
          label: 'Idioma por defecto',
          type: 'select',
          required: true,
          value: 'es',
          options: [
            { value: 'es', label: 'Español' },
            { value: 'en', label: 'English' },
            { value: 'pt', label: 'Português' },
            { value: 'fr', label: 'Français' },
            { value: 'de', label: 'Deutsch' },
            { value: 'it', label: 'Italiano' },
            { value: 'ca', label: 'Català' },
          ],
        },
        {
          // Enable automatic grammar checks inside the WYSIWYG editor.
          name: 'auto_check',
          label: 'Revisión automática en el editor WYSIWYG',
          type: 'checkbox',
          value: true,
        },
      ],
    },
    {
      id: 'help',
      title: 'Documentación',
      skippable: true,
      render: (ctx: WizardStepContext) => `
        ${infoBox('success', 'Configuración lista', 'El corrector se activará en el editor de borradores.')}
        <ul style="margin:8px 0 0 18px">
          <li>${officialLink('https://languagetool.org/http-api/', 'LanguageTool HTTP API')}</li>
        </ul>
        <p style="margin-top:12px;"><a href="/admin/help/grammar" target="_blank">Ver ayuda del panel →</a></p>
      `,
    },
  ],
};
