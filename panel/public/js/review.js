// Review composer page behaviors: live preview, SEO checklist, AI improve flow
// and best-time scheduling badge. Server data arrives via data-* attributes on
// this script tag (see reviewDetailPage in src/views.ts).
(() => {
  const scriptEl = document.currentScript;
  const dataset = (scriptEl && scriptEl.dataset) || {};
  const keywords = JSON.parse(dataset.keywords || '[]');
  const draftId = dataset.draftId || '';
  const bestTimeSlots = JSON.parse(dataset.bestTimeSlots || '[]');

  function escapeHtmlClient(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function updatePreview() {
    const title = document.getElementById('review-title').value;
    const editor = document.getElementById('review-editor');
    const preview = document.getElementById('review-preview');
    if (!editor || !preview) return;
    preview.innerHTML = '<h1>' + escapeHtmlClient(title) + '</h1>' + editor.innerHTML;
  }

  function seoCheck() {
    const title = document.getElementById('review-title').value;
    const editor = document.getElementById('review-editor');
    const html = editor ? editor.innerHTML : '';
    const plain = document.getElementById('review-text').value;
    const words = (plain.trim().match(/\S+/g) || []).length;
    const titleMatch = keywords.filter(k => title.toLowerCase().includes(k.toLowerCase())).length;
    const contentMatch = keywords.filter(k => plain.toLowerCase().includes(k.toLowerCase())).length;
    const hasH1 = /<h1[\s>]/i.test(html);
    const hasH2 = /<h2[\s>]/i.test(html);

    document.getElementById('seo-words').textContent = words;
    document.getElementById('seo-words').parentElement.className = 'seo-card ' + (words >= 150 ? 'ok' : words >= 80 ? 'warn' : 'bad');

    document.getElementById('seo-title-keywords').textContent = titleMatch + '/' + keywords.length;
    document.getElementById('seo-title-keywords').parentElement.className = 'seo-card ' + (titleMatch > 0 ? 'ok' : keywords.length ? 'warn' : 'bad');

    document.getElementById('seo-content-keywords').textContent = contentMatch + '/' + keywords.length;
    document.getElementById('seo-content-keywords').parentElement.className = 'seo-card ' + (contentMatch >= Math.min(2, keywords.length) ? 'ok' : contentMatch > 0 ? 'warn' : 'bad');

    document.getElementById('seo-headings').textContent = hasH1 && hasH2 ? 'OK' : hasH2 ? 'Falta H1' : hasH1 ? 'Falta H2' : 'Sin títulos';
    document.getElementById('seo-headings').parentElement.className = 'seo-card ' + (hasH1 && hasH2 ? 'ok' : 'warn');
  }

  document.getElementById('review-title').addEventListener('input', function(){ updatePreview(); seoCheck(); });
  const reviewEditor = document.getElementById('review-editor');
  if (reviewEditor) reviewEditor.addEventListener('input', function(){ updatePreview(); seoCheck(); });

  function getCsrfToken() {
    const m = document.cookie.match(/csrf_token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  const improveBtn = document.getElementById('improve-btn');
  const improveMode = document.getElementById('improve-mode');
  const improveExtra = document.getElementById('improve-extra');
  const improveMessage = document.getElementById('improve-message');
  const reviewTitle = document.getElementById('review-title');
  const reviewText = document.getElementById('review-text');

  function showImproveMessage(text, isError) {
    improveMessage.textContent = text;
    improveMessage.style.display = 'block';
    improveMessage.className = 'alert ' + (isError ? 'error' : 'success');
  }

  improveBtn.addEventListener('click', async function() {
    improveBtn.disabled = true;
    improveBtn.textContent = 'Generando mejora...';
    improveMessage.style.display = 'none';
    try {
      const res = await fetch('/admin/api/drafts/' + draftId + '/improve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': getCsrfToken(),
        },
        body: JSON.stringify({
          mode: improveMode.value,
          extra_instruction: improveExtra.value,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        showImproveMessage(data.error || 'Error al generar la mejora.', true);
        return;
      }
      const confirmed = await confirmDialog({ message: 'Se generó una nueva versión. ¿Querés reemplazar el título y contenido actuales? Podés deshacer con Ctrl+Z.', danger: false });
      if (confirmed) {
        reviewTitle.value = data.title;
        reviewText.value = data.content;
        if (window.__setreviewEditorMarkdown) window.__setreviewEditorMarkdown(data.content);
        updatePreview();
        seoCheck();
        showImproveMessage('Título y contenido actualizados. Recordá guardar los cambios.', false);
      } else {
        showImproveMessage('Mejora generada pero no aplicada. Copiala manualmente si querés usarla.', false);
      }
    } catch (err) {
      showImproveMessage('Error de red: ' + err.message, true);
    } finally {
      improveBtn.disabled = false;
      improveBtn.textContent = 'Generar mejora';
    }
  });

  updatePreview();
  seoCheck();
})();

(() => {
  const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const slots = bestTimeSlots;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function escapeHtmlClient(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }
  function nextDateForDay(dow, hour) {
    const now = new Date();
    let diff = (dow - now.getDay() + 7) % 7;
    const date = new Date(now);
    date.setDate(now.getDate() + diff);
    if (diff === 0 && date.getHours() >= hour) date.setDate(date.getDate() + 7);
    date.setHours(hour, 0, 0, 0);
    return date;
  }
  function updateBadge() {
    const scheduleRadio = document.querySelector('input[name=publish_when][value=schedule]');
    const badge = document.getElementById('schedule-match-badge');
    if (!scheduleRadio || !badge) return;
    if (!scheduleRadio.checked) { badge.style.display = 'none'; return; }
    const dateInput = document.querySelector('input[name=scheduled_date]');
    const timeInput = document.querySelector('input[name=scheduled_time]');
    if (!dateInput || !timeInput || !dateInput.value || !timeInput.value) { badge.style.display = 'none'; return; }
    const d = new Date(dateInput.value + 'T' + timeInput.value);
    if (Number.isNaN(d.getTime())) { badge.style.display = 'none'; return; }
    const dow = d.getDay();
    const hour = d.getHours();
    const match = slots.find(function(s) { return dayNames.indexOf(s.dayOfWeek) === dow && s.hour === hour; });
    if (match) {
      badge.style.display = 'block';
      badge.innerHTML = '<span class="badge approved">Coincide con mejor horario</span> <span style="color:var(--muted);font-size:0.85rem;">' + escapeHtmlClient(match.dayOfWeek) + ' ' + pad(match.hour) + ':00 · score ' + match.score + '</span>';
    } else {
      badge.style.display = 'block';
      badge.innerHTML = '<span class="badge warning">No coincide con un horario recomendado</span>';
    }
  }
  document.querySelectorAll('.best-time-slot-btn').forEach(function(btn) {
    btn.addEventListener('click', function() {
      const dow = parseInt(btn.getAttribute('data-day') || '0', 10);
      const hour = parseInt(btn.getAttribute('data-hour') || '0', 10);
      const date = nextDateForDay(dow, hour);
      const dateInput = document.querySelector('input[name=scheduled_date]');
      const timeInput = document.querySelector('input[name=scheduled_time]');
      const scheduleRadio = document.querySelector('input[name=publish_when][value=schedule]');
      if (dateInput) dateInput.value = date.toISOString().slice(0, 10);
      if (timeInput) timeInput.value = pad(hour) + ':00';
      if (scheduleRadio) {
        scheduleRadio.checked = true;
        const scheduleFields = document.getElementById('schedule-fields');
        if (scheduleFields) scheduleFields.style.display = 'block';
      }
      updateBadge();
    });
  });
  document.querySelectorAll('input[name=publish_when], input[name=scheduled_date], input[name=scheduled_time]').forEach(function(el) {
    el.addEventListener('change', updateBadge);
  });
  updateBadge();
})();
