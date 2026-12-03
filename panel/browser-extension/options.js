// Options page script for the Reteia browser extension.

(function () {
  'use strict';

  const els = {
    panelUrl: document.getElementById('panel-url'),
    apiKey: document.getElementById('api-key'),
    saveBtn: document.getElementById('save-btn'),
    testBtn: document.getElementById('test-btn'),
    saved: document.getElementById('saved'),
    status: document.getElementById('status'),
  };

  function setStatus(message, type = 'info') {
    els.status.textContent = message;
    els.status.className = `status show ${type}`;
  }

  function clearStatus() {
    els.status.className = 'status';
    els.status.textContent = '';
  }

  async function loadSettings() {
    const [panelUrl, apiKey] = await Promise.all([getPanelUrl(), getApiKey()]);
    els.panelUrl.value = panelUrl;
    els.apiKey.value = apiKey;
  }

  async function saveSettings() {
    clearStatus();
    const panelUrl = els.panelUrl.value.trim();
    const apiKey = els.apiKey.value.trim();

    if (!panelUrl) {
      setStatus('La URL del panel es obligatoria.', 'error');
      return;
    }
    if (!apiKey) {
      setStatus('La API key es obligatoria.', 'error');
      return;
    }

    await Promise.all([setPanelUrl(panelUrl), setApiKey(apiKey)]);
    els.saved.hidden = false;
    setTimeout(() => {
      els.saved.hidden = true;
    }, 2000);
  }

  async function testConnection() {
    clearStatus();
    const panelUrl = await getPanelUrl();
    const apiKey = await getApiKey();

    if (!panelUrl || !apiKey) {
      setStatus('Guardá primero la URL del panel y la API key.', 'error');
      return;
    }

    setStatus('Probando conexión…', 'info');
    try {
      const res = await fetch(buildUrl(panelUrl, '/api/extension/quick-post'), {
        method: 'OPTIONS',
        headers: { 'X-Extension-Api-Key': apiKey },
      });
      if (res.ok || res.status === 204 || res.status === 405) {
        setStatus('Conexión OK. El panel responde.', 'success');
      } else {
        const data = await res.json().catch(() => ({}));
        setStatus(data.error || `Error ${res.status}`, 'error');
      }
    } catch (err) {
      setStatus(err.message || 'No se pudo conectar con el panel.', 'error');
    }
  }

  els.saveBtn.addEventListener('click', saveSettings);
  els.testBtn.addEventListener('click', testConnection);

  loadSettings();
})();
