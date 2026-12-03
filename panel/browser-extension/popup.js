// Popup script for the Reteia browser extension.

(function () {
  'use strict';

  const els = {
    apiKey: document.getElementById('api-key'),
    network: document.getElementById('network'),
    tone: document.getElementById('tone'),
    accountId: document.getElementById('account-id'),
    accountRow: document.getElementById('account-row'),
    title: document.getElementById('title'),
    url: document.getElementById('url'),
    selectedText: document.getElementById('selected-text'),
    imageUrl: document.getElementById('image-url'),
    imagePreview: document.getElementById('image-preview'),
    clipBtn: document.getElementById('clip-btn'),
    generateBtn: document.getElementById('generate-btn'),
    status: document.getElementById('status'),
    openOptions: document.getElementById('open-options'),
  };

  function setStatus(message, type = 'info') {
    els.status.textContent = message;
    els.status.className = `status show ${type}`;
  }

  function clearStatus() {
    els.status.className = 'status';
    els.status.textContent = '';
  }

  async function loadStoredValues() {
    const [apiKey, panelUrl] = await Promise.all([getApiKey(), getPanelUrl()]);
    els.apiKey.value = apiKey;
    if (!panelUrl || panelUrl === DEFAULT_PANEL_URL) {
      setStatus('Configurá la URL del panel en Opciones.', 'info');
    }
  }

  async function readPendingClip() {
    const raw = await getStoredValue('reteia_pending_clip');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function applyClip(clip) {
    if (!clip) return;
    els.title.value = clip.title || '';
    els.url.value = clip.pageUrl || '';
    els.selectedText.value = clip.selectedText || '';
    els.imageUrl.value = clip.imageUrl || '';
    updateImagePreview();
  }

  async function clipCurrentPage() {
    clearStatus();
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) {
        setStatus('No se pudo acceder a la pestaña activa.', 'error');
        return;
      }
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'clipPage' }).catch(async () => {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        return chrome.tabs.sendMessage(tab.id, { action: 'clipPage' });
      });
      if (response?.success) {
        applyClip(response.clip);
        setStatus('Página extraída. Revisá los datos y generá el borrador.', 'success');
      } else {
        setStatus(response?.error || 'No se pudo extraer la página.', 'error');
      }
    } catch (err) {
      setStatus(err.message || 'Error extrayendo la página.', 'error');
    }
  }

  function updateImagePreview() {
    const url = els.imageUrl.value.trim();
    if (url) {
      els.imagePreview.src = url;
      els.imagePreview.hidden = false;
    } else {
      els.imagePreview.hidden = true;
      els.imagePreview.src = '';
    }
  }

  function validate() {
    const apiKey = els.apiKey.value.trim();
    const url = els.url.value.trim();
    if (!apiKey) return 'Ingresá tu API key.';
    if (!url) return 'Ingresá la URL del contenido.';
    return null;
  }

  async function generateDraft() {
    clearStatus();
    const error = validate();
    if (error) {
      setStatus(error, 'error');
      return;
    }

    const apiKey = els.apiKey.value.trim();
    const panelUrl = await getPanelUrl();
    const body = {
      url: els.url.value.trim(),
      title: els.title.value.trim(),
      selectedText: els.selectedText.value.trim(),
      imageUrl: els.imageUrl.value.trim() || undefined,
      network: els.network.value,
      tone: els.tone.value,
      accountId: els.accountId.value ? parseInt(els.accountId.value, 10) : undefined,
    };

    els.generateBtn.disabled = true;
    setStatus('Generando borrador…', 'info');

    try {
      const res = await fetch(buildUrl(panelUrl, '/api/extension/quick-post'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Extension-Api-Key': apiKey,
        },
        body: JSON.stringify(body),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(data.error || `Error ${res.status}`, 'error');
        return;
      }

      const previewUrl = data.previewUrl || buildUrl(panelUrl, `/admin/review/${data.draftId}`);
      setStatus(`Borrador #${data.draftId} creado.`, 'success');
      window.open(previewUrl, '_blank');
    } catch (err) {
      setStatus(err.message || 'Error de conexión con el panel.', 'error');
    } finally {
      els.generateBtn.disabled = false;
    }
  }

  function openOptionsPage(e) {
    e.preventDefault();
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open(chrome.runtime.getURL('options.html'), '_blank');
    }
  }

  els.clipBtn.addEventListener('click', clipCurrentPage);
  els.generateBtn.addEventListener('click', generateDraft);
  els.openOptions.addEventListener('click', openOptionsPage);
  els.imageUrl.addEventListener('input', updateImagePreview);

  // Persist API key as the user types.
  els.apiKey.addEventListener('change', () => setApiKey(els.apiKey.value.trim()));

  loadStoredValues();
  readPendingClip().then((clip) => {
    if (clip) applyClip(clip);
  });
})();
