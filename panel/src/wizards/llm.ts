/**
 * llm.ts - Large language model provider setup wizard
 *
 * Defines the guided configuration flow for adding one or more LLM providers
 * to the Reteia panel. It supports local and cloud providers, API key capture,
 * endpoint defaults, model selection and fallback ordering.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, codeBlock
} from '../wizard-framework';
import { escapeHtml } from '../views';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * llmWizard - Guided setup for connecting LLM providers.
 *
 * Allows administrators to choose a provider, enter an API key, set the base
 * endpoint and model, tune sampling parameters, test connectivity and define
 * fallback ordering across multiple providers.
 */
export const llmWizard: Wizard = {
  id: 'llm',
  title: 'Conexión a modelos de lenguaje (LLM)',
  description: 'Conectá uno o más proveedores de IA para generar contenido, investigar y responder mensajes.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a10 10 0 1 0 10 10H12V2z"/><path d="M12 2a10 10 0 0 1 10 10"/><path d="M12 12L4.93 4.93"/></svg>',
  steps: [
    {
      id: 'provider',
      title: 'Elegir proveedor',
      intro: 'Seleccioná el proveedor de modelos de lenguaje que querés configurar. Podés agregar varios y ordenarlos por fallback.',
      fields: [
        {
          name: 'provider',
          label: 'Proveedor',
          type: 'select',
          required: true,
          value: 'ollama',
          options: [
            { value: 'ollama', label: 'Ollama (local)' },
            { value: 'openai', label: 'OpenAI' },
            { value: 'openrouter', label: 'OpenRouter' },
            { value: 'groq', label: 'Groq (gratis, ultrarrápido)' },
            { value: 'cerebras', label: 'Cerebras' },
            { value: 'deepseek', label: 'DeepSeek' },
            { value: 'qwen', label: 'Qwen (Alibaba)' },
            { value: 'custom', label: 'Otro compatible con OpenAI' },
          ],
        },
      ],
    },
    {
      id: 'apikey',
      title: 'Obtener API key',
      intro: 'Cada proveedor requiere una API key. Te dejamos los links oficiales.',
      skippable: true,
      render: () => `
        ${serviceTutorialPanel('llm')}
        ${infoBox('warning', 'Seguridad', 'La API key se almacena encriptada en la base de datos. No la compartas ni la subas a repositorios públicos.')}
        <ul class="wizard-provider-links">
          <li>${officialLink('https://ollama.com/download', 'Descargar Ollama')}</li>
          <li>${officialLink('https://platform.openai.com/api-keys', 'OpenAI API keys')}</li>
          <li>${officialLink('https://openrouter.ai/keys', 'OpenRouter API keys')}</li>
          <li>${officialLink('https://console.groq.com/keys', 'Groq API keys')}</li>
          <li>${officialLink('https://cloud.cerebras.ai/', 'Cerebras Cloud')}</li>
          <li>${officialLink('https://platform.deepseek.com/api_keys', 'DeepSeek API keys')}</li>
          <li>${officialLink('https://dashscope.aliyun.com/', 'Qwen / Dashscope')}</li>
        </ul>
        <p style="margin-top:12px">La API key se carga en el paso siguiente, junto al endpoint, para poder probar la conexión antes de guardar.</p>
      `,
    },
    {
      id: 'endpoint',
      title: 'Endpoint, modelo y parámetros',
      intro: 'Configurá la URL del servicio, el modelo, temperatura y límite de tokens.',
      render: (ctx: WizardStepContext) => {
        const provider = String(ctx.data.provider || 'ollama');
        // Provider-specific base URLs; custom providers start blank so the user must type the full URL.
        const endpointDefaults: Record<string, string> = {
          ollama: 'http://localhost:11434',
          openai: 'https://api.openai.com/v1',
          openrouter: 'https://openrouter.ai/api/v1',
          groq: 'https://api.groq.com/openai/v1',
          cerebras: 'https://api.cerebras.ai/v1',
          deepseek: 'https://api.deepseek.com/v1',
          qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          custom: 'https://',
        };
        // Sensible default models for each provider; an empty value forces the user to choose for custom endpoints.
        // groq: verificado al 2026-11-12 en https://console.groq.com/docs/models (los viejos
        // llama3-70b-8192 / llama-3.3-70b-versatile fueron deprecados; hoy el texto self-serve
        // es openai/gpt-oss-120b y openai/gpt-oss-20b).
        const modelDefaults: Record<string, string> = {
          ollama: 'comway-default',
          openai: 'gpt-4o-mini',
          openrouter: 'google/gemini-2.0-flash-exp:free',
          groq: 'openai/gpt-oss-120b',
          cerebras: 'llama3.1-70b',
          deepseek: 'deepseek-chat',
          qwen: 'qwen-turbo',
          custom: '',
        };
        const currentModel = String(ctx.data.model || modelDefaults[provider] || '');
        return `
          ${renderWizardFields([
            { name: 'name', label: 'Nombre interno', required: true, placeholder: 'Mi proveedor LLM', value: ctx.data.name || `${provider} default` },
            { name: 'endpoint', label: 'Endpoint base', type: 'url', required: true, value: ctx.data.endpoint || endpointDefaults[provider] || '' },
            { name: 'api_key', label: 'API key', type: 'password', placeholder: 'sk-...', value: ctx.data.api_key || '' },
          ], ctx.data)}
          <div class="form-group field-type-select" data-role="model-picker">
            <label for="field-model">Modelo <span class="required">*</span></label>
            <input type="hidden" name="model" value="${escapeHtml(currentModel)}">
            <select id="field-model" data-role="model-select">
              <option value="${escapeHtml(currentModel)}">${escapeHtml(currentModel || 'Elegí un modelo…')}</option>
              <option value="__manual">Ingresar a mano…</option>
            </select>
            <input type="text" data-role="model-manual" name="_model_manual" placeholder="Nombre exacto del modelo" style="display:none; margin-top:6px;" value="">
            <p class="field-help" data-role="model-hint">Los modelos disponibles se cargan automáticamente desde el proveedor.</p>
          </div>
          ${renderWizardFields([
            { name: 'temperature', label: 'Temperatura', type: 'range', min: 0, max: 2, step: 0.1, value: ctx.data.temperature ?? 0.7 },
            { name: 'max_tokens', label: 'Max tokens', type: 'number', value: ctx.data.max_tokens || 2000, min: 100, max: 128000 },
          ], ctx.data)}
          <div class="wizard-probe" data-provider="${escapeHtml(provider)}">
            <button type="button" class="btn btn-secondary" data-action="probe-llm">Probar conexión</button>
            <div data-role="probe-result" style="margin-top:10px"></div>
          </div>
          ${infoBox('tip', 'Temperatura', 'Valores bajos (0.2-0.5) generan texto más predecible; valores altos (0.8-1.2) más creativo. Para contenido corporativo recomendamos 0.6-0.8.')}
          <script>
          (() => {
            const root = document.querySelector('.wizard-probe');
            if (!root) return;
            const provider = root.dataset.provider;
            const val = (n) => { const el = document.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
            const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
            const csrfMatch = document.cookie.match(/csrf_token=([^;]+)/);
            const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : '';

            // Model picker: the select is populated from /admin/settings/models
            // (live provider data, never hardcoded options). "Ingresar a mano…"
            // reveals a free-text input; if the listing fails, that manual input
            // is the fallback. The real value always lives in the hidden input.
            const picker = document.querySelector('[data-role="model-picker"]');
            const hidden = picker.querySelector('[name="model"]');
            const select = picker.querySelector('[data-role="model-select"]');
            const manual = picker.querySelector('[data-role="model-manual"]');
            const hint = picker.querySelector('[data-role="model-hint"]');
            const sync = () => {
              if (select.value === '__manual') {
                manual.style.display = '';
                hidden.value = manual.value.trim();
              } else {
                manual.style.display = 'none';
                hidden.value = select.value;
              }
            };
            select.addEventListener('change', sync);
            manual.addEventListener('input', sync);

            const loadModels = async () => {
              hint.textContent = 'Buscando modelos disponibles…';
              try {
                const q = new URLSearchParams({ provider, endpoint: val('endpoint'), api_key: val('api_key') });
                const res = await fetch('/admin/settings/models?' + q.toString(), { headers: { 'Accept': 'application/json' } });
                const data = await res.json();
                if (!data.success || !data.models || !data.models.length) {
                  throw new Error(data.error || 'el proveedor no devolvió modelos');
                }
                const current = hidden.value;
                select.innerHTML = data.models.map((m) => '<option value="' + esc(m) + '"' + (m === current ? ' selected' : '') + '>' + esc(m) + '</option>').join('') +
                  '<option value="__manual">Ingresar a mano…</option>';
                if (current && !data.models.includes(current)) {
                  select.value = '__manual';
                  manual.value = current;
                }
                hint.textContent = data.models.length + ' modelos detectados. Elegí uno del listado o ingresá a mano.';
                sync();
              } catch (e) {
                select.value = '__manual';
                manual.style.display = '';
                manual.value = hidden.value;
                hint.textContent = 'No se pudieron listar los modelos (' + e.message + '). Ingresá el nombre a mano.';
              }
            };
            loadModels();

            // Probe: connection test only. Model listing already happened above.
            root.querySelector('[data-action="probe-llm"]').addEventListener('click', async () => {
              const out = root.querySelector('[data-role="probe-result"]');
              out.innerHTML = '<em>Probando conexión…</em>';
              try {
                const res = await fetch('/admin/settings/test-llm', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'x-csrf-token': csrfToken },
                  body: JSON.stringify({ provider, endpoint: val('endpoint'), api_key: val('api_key'), model: val('model') })
                });
                const data = await res.json();
                out.innerHTML = data.success
                  ? '<div class="info-box info-box-success"><strong>Conexión OK (' + (data.model || '') + ')</strong><div>Respuesta: ' + String(data.text || '').slice(0, 100) + '</div></div>'
                  : '<div class="info-box info-box-warning"><strong>Error de conexión</strong><div>' + String(data.error || 'desconocido') + '</div></div>';
              } catch (e) {
                out.innerHTML = '<div class="info-box info-box-warning"><strong>No se pudo probar</strong><div>' + e.message + '</div></div>';
              }
            });
          })();
          </script>
        `;
      },
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el panel pueda comunicarse con el proveedor.',
      skippable: true,
      render: (ctx: WizardStepContext) => {
        const r = ctx.llmTestResult;
        const resultHtml = !r
          ? infoBox('info', 'Test', 'Avanzá para ejecutar el test con los datos cargados.')
          : r.skipped
            ? infoBox('warning', 'Test no ejecutado', escapeHtml(r.error || ''))
            : r.success
              ? infoBox('success', 'Conexión OK', `El proveedor respondió correctamente (${escapeHtml(r.model || '')}). Respuesta: ${escapeHtml((r.text || '').slice(0, 100))}`)
              : infoBox('warning', 'Error de conexión', escapeHtml(r.error || 'Error desconocido'));
        return `
          ${resultHtml}
          ${infoBox('info', 'Cómo funciona', 'Al llegar a este paso el panel ya envió una petición de prueba al proveedor con los datos que cargaste. Si falla, revisá la API key, el endpoint y el modelo en el paso anterior, o usá el botón "Probar conexión y cargar modelos" que está junto a los campos.')}
          ${infoBox('warning', 'Accesibilidad', 'Asegurate de que el proveedor esté accesible desde el servidor del panel. Ollama local debe estar ejecutándose en la URL indicada.')}
        `;
      },
    },
    {
      // Fallback priority is edited in the LLM settings list, not inside this wizard step.
      id: 'fallback',
      title: 'Orden de fallback',
      intro: 'Si configurás varios proveedores, el panel puede usarlos en orden cuando uno falle.',
      skippable: true,
      render: () => `
        ${infoBox('info', 'Fallback', 'El orden de fallback se define desde la lista de configuraciones LLM en /admin/settings/llm. Arrastrá las tarjetas para cambiar la prioridad.')}
        ${infoBox('tip', 'Recomendación', 'Configurá al menos un proveedor local (Ollama) y uno en la nube para tener redundancia sin costos extra en pruebas.')}
      `,
    },
  ],
};
