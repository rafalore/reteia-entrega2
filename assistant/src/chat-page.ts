/**
 * @file chat-page.ts
 * @brief Branded chat client served at `GET /` of the assistant service.
 *
 * @description
 * The public `/` route of assistant.comway.com.ar used to be a placeholder
 * ("Servicio API…"). The owner asked for a real page: a self-contained
 * chat client that talks to the same `POST /api/chat` contract the site's
 * AI-First widget uses (session id in `x-session-id`, answer validated by
 * `schema.ts`). Everything is inline HTML+JS (no build step, no external
 * assets) so the service stays a single-file deploy.
 *
 * The page is a pure function of `enabled`: when the assistant is disabled
 * the form is replaced by an explanatory panel pointing to the classic
 * site, mirroring the `vacio` contract of the orchestrator.
 *
 * Related files:
 *   - `server.ts`: mounts this page at `/`.
 *   - `schema.ts`: answer contract rendered here (texto/fuentes/payload).
 */

export interface ChatPageOptions {
  /** Mirror of config.enabled; false renders the disabled panel. */
  enabled: boolean;
  /** Public site URL linked from header/footer. */
  siteUrl: string;
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function chatPageHtml(opts: ChatPageOptions): string {
  const disabledPanel = `
    <div class="panel disabled" role="status">
      <h2>Asistente temporalmente no disponible</h2>
      <p>El modo AI-First está desactivado en este momento. Podés seguir navegando el
      sitio completo de Comway con toda la información de servicios, casos de éxito y contacto.</p>
      <p><a class="cta" href="${esc(opts.siteUrl)}" target="_blank" rel="noopener">Ir a comway.com.ar</a></p>
    </div>`;

  const chatUi = `
    <div id="chat" class="chat" aria-live="polite"></div>
    <form id="form" class="composer" autocomplete="off">
      <label class="sr" for="msg">Escribí tu consulta</label>
      <input id="msg" name="msg" required maxlength="2000" placeholder="¿Qué servicio de Comway te interesa?"
        autofocus />
      <button id="send" type="submit">Enviar</button>
    </form>
    <p class="fine">Las respuestas se generan con información del sitio de Comway.
      Para cotizaciones o temas complejos, un especialista humano te contacta.</p>`;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Comway AI — Asistente</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    background:#00081A; color:#E6F0FF; min-height:100vh; display:flex; flex-direction:column; }
  header { padding:1rem 1.25rem; display:flex; align-items:center; gap:.75rem;
    border-bottom:1px solid #12305E; }
  header .dot { width:10px; height:10px; border-radius:50%; background:#00FFFF;
    box-shadow:0 0 8px #00FFFF; }
  header h1 { font-size:1rem; margin:0; font-weight:600; letter-spacing:.02em; }
  header a.site { margin-left:auto; color:#8FB8FF; font-size:.85rem; text-decoration:none; }
  header a.site:hover { color:#00FFFF; }
  main { flex:1; width:100%; max-width:46rem; margin:0 auto; padding:1rem 1rem 2rem;
    display:flex; flex-direction:column; }
  .chat { flex:1; overflow-y:auto; display:flex; flex-direction:column; gap:.75rem;
    padding:.5rem 0 1rem; }
  .msg { max-width:85%; padding:.65rem .9rem; border-radius:.9rem; line-height:1.45;
    white-space:pre-wrap; word-break:break-word; font-size:.95rem; }
  .msg.user { align-self:flex-end; background:#0A2A66; border-bottom-right-radius:.25rem; }
  .msg.bot { align-self:flex-start; background:#0D1B3D; border:1px solid #12305E;
    border-bottom-left-radius:.25rem; }
  .msg.error { align-self:flex-start; background:#3D0D1B; border:1px solid #66122A; color:#FFD6E0; }
  .msg .fuentes { margin-top:.5rem; font-size:.78rem; opacity:.85; }
  .msg .fuentes a { color:#00FFFF; }
  .comp.card { margin-top:.5rem; }
  .comp.card a { color:#00FFFF; font-weight:600; }
  ul.comp.lista { margin:.5rem 0 0; padding-left:1.2rem; }
  table.comp.tabla { margin-top:.5rem; border-collapse:collapse; font-size:.85rem; }
  table.comp.tabla th, table.comp.tabla td { border:1px solid #12305E; padding:.3rem .6rem; text-align:left; }
  .typing { align-self:flex-start; padding:.65rem .9rem; opacity:.6; font-style:italic; }
  form.composer { display:flex; gap:.5rem; }
  form.composer input { flex:1; background:#0D1B3D; border:1px solid #12305E; color:#E6F0FF;
    border-radius:.7rem; padding:.7rem .9rem; font-size:.95rem; outline:none; }
  form.composer input:focus { border-color:#00FFFF; }
  form.composer button { background:#00C2C2; color:#001018; border:0; border-radius:.7rem;
    padding:0 1.2rem; font-weight:700; cursor:pointer; }
  form.composer button:disabled { opacity:.5; cursor:default; }
  .fine { font-size:.75rem; opacity:.55; margin:.75rem 0 0; }
  .panel.disabled { background:#0D1B3D; border:1px solid #12305E; border-radius:.9rem;
    padding:1.25rem; margin-top:1rem; }
  .panel.disabled h2 { margin-top:0; font-size:1.05rem; }
  a.cta { color:#001018; background:#00C2C2; padding:.55rem 1rem; border-radius:.6rem;
    text-decoration:none; font-weight:700; display:inline-block; }
  .sr { position:absolute; left:-9999px; }
  footer { padding:.75rem 1.25rem; font-size:.75rem; opacity:.5; text-align:center;
    border-top:1px solid #12305E; }
</style>
</head>
<body>
<header>
  <span class="dot" aria-hidden="true"></span>
  <h1>Comway AI</h1>
  <a class="site" href="${esc(opts.siteUrl)}" target="_blank" rel="noopener">comway.com.ar</a>
</header>
<main>
  ${opts.enabled ? chatUi : disabledPanel}
</main>
<footer>Comway SRL · Salta, Argentina</footer>
<script>
(function () {
  var form = document.getElementById('form');
  if (!form) return; // disabled panel: no chat wiring

  var chat = document.getElementById('chat');
  var input = document.getElementById('msg');
  var btn = document.getElementById('send');

  var sessionId = null;
  try { sessionId = localStorage.getItem('cw_session'); } catch (e) {}
  if (!sessionId) {
    sessionId = (crypto.randomUUID ? crypto.randomUUID() : 's-' + Date.now() + '-' + Math.random());
    try { localStorage.setItem('cw_session', sessionId); } catch (e) {}
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function addMsg(cls, html) {
    var d = document.createElement('div');
    d.className = 'msg ' + cls;
    d.innerHTML = html;
    chat.appendChild(d);
    chat.scrollTop = chat.scrollHeight;
    return d;
  }

  function typing() {
    var d = document.createElement('div');
    d.className = 'typing';
    d.textContent = 'Escribiendo…';
    chat.appendChild(d);
    chat.scrollTop = chat.scrollHeight;
    return d;
  }

  function renderAnswer(a) {
    var html = esc(a.texto || '');
    if (a.component_key === 'card' && a.payload) {
      var title = typeof a.payload.title === 'string' ? a.payload.title : '';
      var href = typeof a.payload.href === 'string' ? a.payload.href : '';
      if (title || href) {
        html += '<div class="comp card">' +
          (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(title || href) + '</a>'
                : esc(title)) + '</div>';
      }
    } else if (a.component_key === 'lista' && Array.isArray(a.payload && a.payload.items)) {
      html += '<ul class="comp lista">' + a.payload.items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>';
    }
    if (Array.isArray(a.fuentes) && a.fuentes.length) {
      html += '<div class="fuentes">Fuentes: ' + a.fuentes.map(function (f) {
        return '<a href="' + esc(f) + '" target="_blank" rel="noopener">' + esc(f) + '</a>';
      }).join(' · ') + '</div>';
    }
    return html;
  }

  /* ── Extracción tolerante del campo "texto" desde JSON parcial (streaming) ── */
  function extractTextoPartial(raw) {
    var keyIdx = raw.indexOf('"texto"');
    if (keyIdx < 0) return null;
    var i = keyIdx + '"texto"'.length;
    while (i < raw.length && /[\s:]/.test(raw[i])) i++;
    if (raw[i] !== '"') return null;
    i++;
    var out = '';
    while (i < raw.length) {
      var ch = raw[i];
      if (ch === '\\') {
        if (i + 1 >= raw.length) break;
        var next = raw[i + 1];
        var map = { '"': '"', '\\': '\\', '/': '/', n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
        out += map[next] !== undefined ? map[next] : next;
        i += 2;
        continue;
      }
      if (ch === '"') return out;
      out += ch;
      i++;
    }
    return out;
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var text = input.value.trim();
    if (!text) return;
    addMsg('user', esc(text));
    input.value = '';
    btn.disabled = true;
    var t = typing();
    var settled = false;
    var bubble = null;
    var streamed = '';
    var shown = '';
    var final = null;

    function cleanup() {
      btn.disabled = false;
      input.focus();
    }
    function fail(msg) {
      if (settled) return;
      settled = true;
      t.remove();
      addMsg('error', esc(msg));
      cleanup();
    }
    function finish() {
      if (settled) return;
      settled = true;
      if (!final) {
        t.remove();
        addMsg('error', esc('No pude procesar la consulta. Probá de nuevo o escribinos desde el sitio.'));
        cleanup();
        return;
      }
      if (final.ok && final.answer) {
        if (final.session_id) {
          sessionId = final.session_id;
          try { localStorage.setItem('cw_session', sessionId); } catch (e) {}
        }
        if (bubble) bubble.innerHTML = renderAnswer(final.answer);
        else { t.remove(); addMsg('bot', renderAnswer(final.answer)); }
      } else {
        t.remove();
        addMsg('error', esc('No pude procesar la consulta. Probá de nuevo o escribinos desde el sitio.'));
      }
      cleanup();
    }
    // Non-stream JSON path (pre-stream failures: 400/429/503 answer as JSON).
    function handleJsonResponse(r) {
      r.json().then(function (body) {
        final = body || { ok: false };
        finish();
      }).catch(function () { fail('Error de conexión con el asistente.'); });
    }

    fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-session-id': sessionId },
      body: JSON.stringify({ message: text, stream: true })
    }).then(function (r) {
      var ct = r.headers.get('content-type') || '';
      if (ct.indexOf('text/event-stream') === -1 || !r.body) {
        handleJsonResponse(r);
        return null;
      }
      var reader = r.body.getReader();
      var dec = new TextDecoder();
      var buf = '';
      function pump() {
        return reader.read().then(function (res) {
          if (res.done) { finish(); return; }
          buf += dec.decode(res.value, { stream: true });
          var frames = buf.split('\n\n');
          buf = frames.pop();
          for (var i = 0; i < frames.length; i++) {
            var line = frames[i].split('\n').filter(function (l) { return l.indexOf('data:') === 0; }).map(function (l) { return l.slice(5).trim(); }).join('');
            if (!line) continue;
            var obj;
            try { obj = JSON.parse(line); } catch (e) { continue; }
            if (obj && typeof obj.t === 'string') {
              if (!bubble) { t.remove(); bubble = addMsg('bot', ''); }
              streamed += obj.t;
              var visible = extractTextoPartial(streamed);
              if (visible !== null) { shown = visible; bubble.textContent = shown; chat.scrollTop = chat.scrollHeight; }
            } else if (obj && typeof obj.ok === 'boolean') {
              final = obj;
            }
          }
          return pump();
        });
      }
      return pump();
    }).catch(function () {
      fail('Error de conexión con el asistente.');
    }).finally(function () {
      if (settled) cleanup();
    });
  });
})();
</script>
</body>
</html>`;
}
