// GNORM CW8 — Co-Work bar (Zero Blind Buttons). Buttons never write: they send an intent
// {selected_ids, current_view, human_intent, constraints} (+ optional typed action) to the agent,
// show the HITL diff card (exact before/after) and only an explicit "Aprobar" applies it.
// The JSON Patch answer (RFC 6902) updates only the touched cells: [data-cw-cell="entity/id/field"].
(function () {
  'use strict';
  var bar = document.querySelector('[data-cowork-view]');
  if (!bar) return;
  var view = bar.getAttribute('data-cowork-view');
  var csrf = (document.cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
  var card = document.getElementById('cowork-card');
  var msg = document.getElementById('cowork-msg');
  var lastRequest = null;
  var LABELS = { active: 'Activa', paused: 'Pausada', completed: 'Completada', archived: 'Archivada' };

  function post(url, body) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); });
  }
  function selected() {
    return Array.prototype.map.call(document.querySelectorAll('input[data-cowork-id]:checked'), function (el) { return el.getAttribute('data-cowork-id'); });
  }
  // Every refusal is explained in plain words with the next step (never a raw technical error).
  var EXPLAIN = {
    agent_disabled: 'El agente está apagado: no se puede cambiar nada ahora. Pedile al dueño que lo vuelva a encender.',
    forbidden: 'No tenés permiso para esta acción. Pedíselo a un administrador.',
    tool_not_allowed: 'Esa acción no corresponde a esta pantalla. Probá desde la pantalla del registro.',
    outside_selection: 'La propuesta tocaba registros que no seleccionaste: no se hizo nada. Marcá los registros correctos.',
    invalid_intent: 'Seleccioná al menos un registro y escribí qué querés hacer.',
    not_found: 'Ese registro ya no existe o no es de tu cuenta.',
    not_pending: 'Esa propuesta ya fue decidida.',
    expired: 'La propuesta venció. Pedila de nuevo.',
    no_change: 'No hay nada que cambiar: los valores ya son esos.',
    diff_mismatch: 'La tarjeta no coincide con la propuesta guardada: recargá la página.'
  };
  function explain(body, fallback) { return (body && EXPLAIN[body.code]) || (body && body.detail) || fallback; }
  function say(text, isError) { msg.textContent = text; msg.className = isError ? 'alert error' : 'alert success'; msg.hidden = false; }
  function show(v) {
    if (v === undefined || v === null) return '—';
    if (typeof v === 'object') return JSON.stringify(v);
    return LABELS[v] || String(v);
  }
  function el(tag, text) { var e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; }

  function renderCard(p, sha) {
    card.innerHTML = '';
    card.appendChild(el('h3', 'Revisá el cambio antes de aplicarlo'));
    card.appendChild(el('p', p.summary + ' · skill ' + p.skill + ' · ' + p.proposal_id));
    var t = el('table'); var h = el('tr');
    ['Registro', 'Campo', 'Valor actual', 'Valor propuesto'].forEach(function (x) { h.appendChild(el('th', x)); });
    t.appendChild(h);
    p.diffs.forEach(function (d) {
      var r = el('tr');
      r.appendChild(el('td', d.entity + ' #' + d.id));
      r.appendChild(el('td', d.field === '*' ? '(registro completo)' : d.field));
      r.appendChild(el('td', show(d.before)));
      r.appendChild(el('td', d.after === undefined || d.after === null ? 'se elimina' : show(d.after)));
      t.appendChild(r);
    });
    card.appendChild(t);
    var ok = el('button', 'Aprobar'); var no = el('button', 'Rechazar'); no.className = 'secondary';
    ok.addEventListener('click', function () {
      ok.disabled = no.disabled = true;
      post('/admin/cowork/proposals/' + encodeURIComponent(p.proposal_id) + '/confirm', { approved: true, diff_sha256: sha }).then(function (res) {
        if (!res.ok && res.body.code === 'stale_diff' && lastRequest) {
          // Self-healing: the record changed while the human was looking; rebuild the proposal with the current values.
          say('El registro cambió mientras esperabas. Esta es la propuesta actualizada con los valores de ahora.');
          return post('/admin/cowork/intent', lastRequest).then(function (again) {
            if (!again.ok) { say(explain(again.body, 'El agente no pudo rehacer la propuesta'), true); return; }
            renderCard(again.body.proposal, again.body.diff_sha256);
          });
        }
        if (!res.ok) { say(explain(res.body, 'No se pudo aplicar'), true); return; }
        applyPatch(res.body.json_patch || []); card.hidden = true; card.innerHTML = ''; say('Cambio aplicado.');
      });
    });
    no.addEventListener('click', function () {
      ok.disabled = no.disabled = true;
      post('/admin/cowork/proposals/' + encodeURIComponent(p.proposal_id) + '/reject', {}).then(function () { card.hidden = true; card.innerHTML = ''; say('Propuesta rechazada. No se cambió nada.'); });
    });
    card.appendChild(ok); card.appendChild(no); card.hidden = false;
  }

  function applyPatch(ops) {
    ops.forEach(function (op) {
      var key = op.path.slice(1).split('/').map(function (s) { return s.replace(/~1/g, '/').replace(/~0/g, '~'); }).join('/');
      if (op.op === 'remove') {
        var row = document.querySelector('[data-cw-row="' + CSS.escape(key.split('/').slice(0, 2).join('/')) + '"]');
        if (row) row.remove();
      } else {
        var cell = document.querySelector('[data-cw-cell="' + CSS.escape(key) + '"]');
        if (cell) cell.textContent = show(op.value);
      }
    });
  }

  function send(intentText, action, args) {
    var ids = selected();
    if (!ids.length) { say('Seleccioná al menos un registro.', true); return; }
    // Live constraints come from the page (data-cowork-constraints on the bar), not a hardcoded value.
    var constraints = {};
    try { constraints = JSON.parse(bar.getAttribute('data-cowork-constraints') || '{}'); } catch (e) { constraints = {}; }
    var body = { intent: { selected_ids: ids, current_view: view, human_intent: intentText, constraints: constraints } };
    if (action) { body.action = action; body.args = args; }
    say('El agente está preparando la propuesta…');
    lastRequest = body;
    post('/admin/cowork/intent', body).then(function (res) {
      if (!res.ok) { say(explain(res.body, 'El agente no pudo proponer'), true); return; }
      msg.hidden = true; renderCard(res.body.proposal, res.body.diff_sha256);
    });
  }

  document.getElementById('cowork-send').addEventListener('click', function () {
    var text = document.getElementById('cowork-intent').value.trim();
    if (!text) { say('Escribí qué querés hacer.', true); return; }
    send(text);
  });
  // Structured buttons (no free text): still go through skill + HITL, the planner is skipped.
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-cowork-action]');
    if (!b) return;
    e.preventDefault();
    var id = b.getAttribute('data-cowork-target');
    if (id) {
      Array.prototype.forEach.call(document.querySelectorAll('input[data-cowork-id]'), function (x) { x.checked = x.getAttribute('data-cowork-id') === id; });
    }
    var ids = selected().map(Number).filter(function (n) { return Number.isInteger(n) && n > 0; });
    var args = JSON.parse(b.getAttribute('data-cowork-args') || '{}');
    args.ids = ids;
    send(b.getAttribute('data-cowork-intent') || b.textContent.trim(), b.getAttribute('data-cowork-action'), args);
  });
})();
