// GNORM CW9 — global HITL interceptor. A sensitive legacy route called with fetch answers 202 + a
// HITL card instead of acting. This shows the card (exact record, before/after); "Aprobar" confirms,
// the ORIGINAL handler runs once and its real response is handed back to the page's own code, so
// every existing page keeps working. "Rechazar" resolves with a 409 (nothing happened).
(function () {
  'use strict';
  if (window.__coworkGate) return; window.__coworkGate = true;
  var nativeFetch = window.fetch.bind(window);
  var csrf = function () { return (document.cookie.match(/csrf_token=([^;]+)/) || [])[1] || ''; };
  function show(v) { return v === undefined || v === null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v); }
  function el(t, x) { var e = document.createElement(t); if (x !== undefined) e.textContent = x; return e; }
  function ask(card) {
    return new Promise(function (resolve) {
      var box = el('div'); box.className = 'card'; box.id = 'cowork-gate-card';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      box.style.cssText = 'position:fixed;z-index:10000;left:50%;top:12%;transform:translateX(-50%);max-width:760px;width:92%;max-height:76vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,.45)';
      var p = card.proposal;
      box.appendChild(el('h3', 'Revisá el cambio antes de aplicarlo'));
      box.appendChild(el('p', p.summary + ' · ' + p.proposal_id + '. No se ejecutó nada todavía.'));
      if (p.datos_faltantes && p.datos_faltantes.length) { box.appendChild(el('p', 'Datos faltantes declarados por el agente:')); var ul = el('ul'); p.datos_faltantes.forEach(function (x) { ul.appendChild(el('li', x)); }); box.appendChild(ul); }
      var t = el('table'); var h = el('tr'); ['Registro', 'Campo', 'Valor actual', 'Valor propuesto'].forEach(function (x) { h.appendChild(el('th', x)); }); t.appendChild(h);
      p.diffs.forEach(function (d) { var r = el('tr'); r.appendChild(el('td', d.entity + ' #' + d.id)); r.appendChild(el('td', d.field === '*' ? '(registro completo)' : d.field)); r.appendChild(el('td', show(d.before))); r.appendChild(el('td', d.after === undefined || d.after === null ? 'se elimina' : show(d.after))); t.appendChild(r); });
      box.appendChild(t);
      var ok = el('button', 'Aprobar'); var no = el('button', 'Rechazar'); no.className = 'secondary';
      box.appendChild(ok); box.appendChild(no); document.body.appendChild(box); ok.focus();
      ok.addEventListener('click', function () { box.remove(); resolve(true); });
      no.addEventListener('click', function () { box.remove(); resolve(false); });
    });
  }
  function errorResponse(status, msg) {
    return new Response(JSON.stringify({ error: msg }), { status: status, headers: { 'Content-Type': 'application/json' } });
  }
  window.fetch = function (input, init) {
    return nativeFetch(input, init).then(function (res) {
      if (res.status !== 202) return res;
      // Only the card parse may fall back to the original response; every later failure is reported.
      return res.clone().json().catch(function () { return null; }).then(function (card) {
        if (!card || card.ui_component !== 'HITL_DIFF_CARD' || !card.proposal || card.proposal.action !== 'legacy.request') return res;
        return ask(card).then(function (approved) {
          var id = encodeURIComponent(card.proposal.proposal_id);
          var hdr = { 'Content-Type': 'application/json', 'x-csrf-token': csrf(), accept: 'application/json' };
          if (!approved) {
            return nativeFetch('/admin/cowork/proposals/' + id + '/reject', { method: 'POST', credentials: 'same-origin', headers: hdr, body: '{}' })
              .then(function (r) { return r.ok ? errorResponse(409, 'Rechazado: no se cambió nada.') : errorResponse(r.status, 'No se pudo rechazar la propuesta.'); },
                    function () { return errorResponse(503, 'Sin conexión: la propuesta sigue pendiente.'); });
          }
          return nativeFetch('/admin/cowork/proposals/' + id + '/confirm', { method: 'POST', credentials: 'same-origin', headers: hdr, body: JSON.stringify({ approved: true, diff_sha256: card.diff_sha256 }) })
            .then(function (r) {
              return r.json().catch(function () { return {}; }).then(function (j) {
                if (!r.ok) return errorResponse(r.status, j.detail || 'No se pudo aplicar');
                var h = { 'Content-Type': j.legacy_content_type || 'text/plain' };
                if (j.legacy_status >= 300 && j.legacy_status < 400) {
                  // Done; the original handler asked to go somewhere: keep that information for the page.
                  h['x-cowork-redirect'] = j.legacy_location || '';
                  return new Response(null, { status: 200, headers: h });
                }
                return new Response(j.legacy_body || '', { status: j.legacy_status, headers: h });
              });
            }, function () { return errorResponse(503, 'Sin conexión: no se aplicó nada.'); });
        });
      });
    });
  };
})();
