// LLM settings page behaviors: provider logo/placeholder sync, model loading
// and submit-button busy state. Server data arrives via data-* attributes on
// this script tag (see llmSettingsPage in src/views.ts).
(() => {
  const scriptEl = document.currentScript;
  const providers = JSON.parse((scriptEl && scriptEl.dataset.providers) || '[]');

  const escapeHtml = (str) => String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

  function updateLlmLogoForProvider(provider) {
    const preview = document.getElementById('llm-provider-logo');
    if (!preview) return;
    preview.innerHTML = '<img src="/static/logos/llm/' + escapeHtml(provider) + '.svg" alt="" class="llm-logo" width="22" height="22" data-img-error="hide">';
  }

  function updateLlmForm(provider) {
    const info = providers.find(p => p.value === provider) || providers[0];
    document.getElementById('llm-endpoint').placeholder = info.placeholder;
    updateLlmLogoForProvider(provider);
    updateLlmOfficialDoc(info);
  }
  window.updateLlmForm = updateLlmForm;

  // CW-199: keep the "Documentación oficial" link next to the API key field
  // pointing at the selected provider's official page. Providers without a
  // docUrl (generic OpenAI-compatible endpoints) fall back to the
  // consolidated help topic that lists every vendor portal.
  function updateLlmOfficialDoc(info) {
    const docEl = document.getElementById('llm-official-doc');
    if (!docEl) return;
    if (info.docUrl) {
      docEl.href = info.docUrl;
      docEl.textContent = info.docLabel;
    } else {
      docEl.href = '/admin/help?topic=enlaces-oficiales';
      docEl.textContent = 'Guía de enlaces oficiales de cada proveedor';
    }
  }

  async function loadAvailableModels() {
    const provider = document.getElementById('llm-provider').value;
    const endpoint = document.querySelector('[name="endpoint"]').value;
    const apiKey = document.querySelector('[name="api_key"]').value;
    const select = document.getElementById('model-select');
    const input = document.getElementById('model-input');
    const status = document.getElementById('models-status');
    const btn = document.getElementById('load-models-btn');

    if (provider === 'generic') {
      status.textContent = 'Para providers genéricos, ingresá el modelo manualmente.';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Cargando...';
    status.textContent = 'Consultando modelos disponibles...';

    try {
      const params = new URLSearchParams({ provider, endpoint, api_key: apiKey });
      const res = await fetch('/admin/settings/models?' + params.toString());
      const data = await res.json();
      if (!data.success || !data.models.length) {
        // Fallback: providers with a curated catalog list (e.g. Groq) offer
        // their known model ids when the live listing fails.
        const info = providers.find(p => p.value === provider);
        if (info && Array.isArray(info.models) && info.models.length) {
          select.innerHTML = info.models.map(m => '<option value="' + escapeHtml(m) + '">' + escapeHtml(m) + '</option>').join('');
          input.value = info.models[0];
          status.textContent = 'No se pudieron consultar los modelos en vivo; mostramos los modelos sugeridos. Podés escribir el modelo manualmente.';
          return;
        }
        status.textContent = 'No se pudieron cargar modelos: ' + (data.error || 'lista vacía') + '. Podés escribir el modelo manualmente.';
        return;
      }
      select.innerHTML = data.models.map(m => '<option value="' + escapeHtml(m) + '">' + escapeHtml(m) + '</option>').join('');
      input.value = data.models[0];
      status.textContent = data.models.length + ' modelos disponibles cargados.';
    } catch (err) {
      status.textContent = 'Error consultando modelos: ' + err.message + '. Podés escribir el modelo manualmente.';
    } finally {
      btn.disabled = false;
      btn.textContent = '↻ Cargar modelos';
    }
  }
  window.loadAvailableModels = loadAvailableModels;

  /* Listeners for the controls previously wired with inline onchange/onclick
     (blocked under a strict CSP). */
  const providerSelect = document.getElementById('llm-provider');
  if (providerSelect) {
    providerSelect.addEventListener('change', () => updateLlmForm(providerSelect.value));
  }
  const modelSelect = document.getElementById('model-select');
  const modelInput = document.getElementById('model-input');
  if (modelSelect && modelInput) {
    modelSelect.addEventListener('change', () => { modelInput.value = modelSelect.value; });
  }
  const loadModelsBtn = document.getElementById('load-models-btn');
  if (loadModelsBtn) {
    loadModelsBtn.addEventListener('click', loadAvailableModels);
  }

  document.querySelectorAll('.settings-action-form').forEach(form => {
    form.addEventListener('submit', () => {
      const btn = form.querySelector('button[type="submit"]');
      if (btn) {
        btn.disabled = true;
        btn.dataset.originalText = btn.textContent;
        btn.textContent = 'Actualizando...';
      }
    });
  });
})();
