/**
 * knowledge/views.ts - Brand Knowledge Base + Prompt Factory wizard UI.
 *
 * Renders the /admin/knowledge page: a four-step, anchor-navigated wizard
 * (Sources -> Review KB -> Generate prompts -> Validate & activate) that
 * talks to the REST API under /admin/api/knowledge/*.
 *
 * All user-facing copy is Spanish; code and comments are English. The page is
 * server-rendered HTML with a vanilla JS inline script, following the same
 * conventions as the rest of the panel (layout/escapeHtml from views.ts,
 * icons from icons.ts, info boxes and wizard CSS from wizard-framework.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { layout, escapeHtml, backButton } from '../views';
import { icon } from '../icons';
import { infoBox, wizardCss } from '../wizard-framework';

/**
 * QaQuestion - A single guided question of the Step 1 Q&A wizard.
 */
export interface QaQuestion {
  id: string;
  question: string;
  help: string;
  placeholder: string;
}

/**
 * QA_QUESTIONS - Guided questions rendered in Step 1. Extend this array to add
 * more questions; each one posts {type:'qa', uri: question, extracted_text: answer}.
 */
export const QA_QUESTIONS: QaQuestion[] = [
  {
    id: 'audiencia',
    question: '¿A quién le habla la empresa?',
    help: 'Describí a tu cliente ideal: tipo de empresa o persona, tamaño, sector, dolor principal que resuelve tu producto.',
    placeholder: 'Ej: PyMEs de logística en Argentina que pierden ventas por mala conectividad...',
  },
  {
    id: 'diferencia',
    question: '¿Qué la diferencia de la competencia?',
    help: 'Lo que nadie más puede decir. Precio, velocidad de instalación, soporte real, tecnología propia, etc.',
    placeholder: 'Ej: Instalamos en 72 hs cuando la media del mercado es 3 semanas...',
  },
  {
    id: 'tono',
    question: '¿Qué tono usa al comunicarse?',
    help: 'Formal o cercano, técnico o simple, serio o con humor. Pensá cómo hablaría tu mejor vendedor.',
    placeholder: 'Ej: Cercano y profesional, sin tecnicismos innecesarios...',
  },
  {
    id: 'jamás',
    question: '¿Qué jamás diría la empresa?',
    help: 'Frases, palabras o promesas que están prohibidas. La IA las va a evitar en todo el contenido.',
    placeholder: 'Ej: "Líderes del mercado", "soluciones innovadoras", prometer plazos sin confirmar...',
  },
  {
    id: 'claims',
    question: '¿Qué promesas o claims puede hacer?',
    help: 'Solo lo que puede respaldar con datos: cifras reales, garantías, certificaciones, tiempos verificables.',
    placeholder: 'Ej: "99,9% de uptime medido en 2025", "garantía escrita de 30 días"...',
  },
  {
    id: 'visual',
    question: '¿Cómo es su estilo visual?',
    help: 'Colores, tipografías, tipo de fotografía o ilustración. Ayuda a que las imágenes generadas parezcan de la marca.',
    placeholder: 'Ej: Fotografía real de técnicos en obra, colores corporativos azul y naranja...',
  },
];

/**
 * KbField - One editable field of the structured brand knowledge base.
 */
export interface KbField {
  key: string;
  label: string;
  help: string;
  multiline: boolean;
}

/**
 * KB_FIELDS - Editable fields of brand_knowledge_base, rendered in Step 2.
 */
export const KB_FIELDS: KbField[] = [
  { key: 'identity', label: 'Identidad', help: 'Quién es la empresa: nombre, qué hace, sector, historia breve.', multiline: true },
  { key: 'audience', label: 'Audiencia', help: 'A quién le habla y qué problema le resuelve.', multiline: true },
  { key: 'tone', label: 'Tono de voz', help: 'Cómo habla: formal/cercano, técnico/simple, uso de humor, etc.', multiline: true },
  { key: 'differentiators', label: 'Diferenciadores', help: 'Qué la separa de la competencia. Lo que nadie más puede decir.', multiline: true },
  { key: 'glossary', label: 'Glosario', help: 'Términos propios de la empresa o del sector y cómo se usan.', multiline: true },
  { key: 'forbidden_phrases', label: 'Frases prohibidas', help: 'Una por línea. La IA nunca las usará y la validación las detecta.', multiline: true },
  { key: 'claims', label: 'Promesas / claims permitidos', help: 'Solo claims respaldables con datos reales.', multiline: true },
  { key: 'visual_style', label: 'Estilo visual', help: 'Colores, tipografía, tipo de imagen. Guía la generación de imágenes.', multiline: true },
];

/**
 * SCOPE_GROUPS - The 22 prompt scopes grouped for the Step 3 picker. Mirrors
 * prompt-factory.ts. (The workflow doc says "21 scopes" but lists 22.)
 */
export const SCOPE_GROUPS: { id: string; label: string; scopes: string[] }[] = [
  {
    id: 'maestros',
    label: 'Prompts maestros',
    scopes: ['system_master', 'image_master', 'image_edit_master', 'video_master', 'audio_master', 'community_master'],
  },
  {
    id: 'redes',
    label: 'Redes sociales',
    scopes: ['linkedin', 'x', 'instagram', 'tiktok', 'facebook', 'youtube', 'bluesky', 'pinterest', 'threads', 'mastodon', 'gbp'],
  },
  {
    id: 'contenido',
    label: 'Contenido',
    scopes: ['blog_seo', 'ads', 'inbox_reply', 'video_script', 'newsletter'],
  },
];

/**
 * SCOPE_LABELS - Friendly Spanish names for every prompt scope.
 */
export const SCOPE_LABELS: Record<string, string> = {
  system_master: 'Prompt maestro del sistema',
  image_master: 'Imagen maestra',
  image_edit_master: 'Edición de imágenes (img2img)',
  video_master: 'Video maestro',
  audio_master: 'Audio maestro',
  community_master: 'Community manager',
  linkedin: 'LinkedIn',
  x: 'X / Twitter',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  youtube: 'YouTube',
  bluesky: 'Bluesky',
  pinterest: 'Pinterest',
  threads: 'Threads',
  mastodon: 'Mastodon',
  gbp: 'Google Business',
  blog_seo: 'Blog / SEO',
  ads: 'Anuncios (Ads)',
  inbox_reply: 'Respuestas de inbox',
  video_script: 'Guiones de video',
  newsletter: 'Newsletter',
};

/**
 * SOURCE_TYPE_LABELS - Badge labels for knowledge source types.
 */
const SOURCE_TYPE_LABELS: Record<string, string> = {
  website: 'Sitio web',
  pdf: 'PDF',
  docx: 'DOCX',
  qa: 'Pregunta guiada',
  social: 'Posts propios',
  text: 'Texto',
  database: 'Base de datos',
  gdrive: 'Google Drive',
  mcp: 'MCP',
};

/**
 * scoreBadgeClass - Map a 0-100 validation score to an existing badge class.
 */
export function scoreBadgeClass(score: number): string {
  if (score >= 80) return 'approved';
  if (score >= 50) return 'pending';
  return 'rejected';
}

/**
 * renderQaQuestionBlock - Render one guided Q&A block of Step 1.
 */
export function renderQaQuestionBlock(q: QaQuestion): string {
  return `
    <div class="kb-qa-block" data-qa-id="${escapeHtml(q.id)}" style="border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin-bottom:14px;background:var(--bg2);">
      <label for="kb-qa-${escapeHtml(q.id)}" style="font-weight:600;display:block;margin-bottom:6px;">${escapeHtml(q.question)}</label>
      <p style="color:var(--muted);font-size:0.85rem;margin:0 0 10px;">${escapeHtml(q.help)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;">
        <textarea id="kb-qa-${escapeHtml(q.id)}" rows="3" placeholder="${escapeHtml(q.placeholder)}" style="flex:1;min-width:240px;margin-bottom:0;"></textarea>
        <button type="button" class="secondary kb-qa-add" data-question="${escapeHtml(q.question)}" data-input="kb-qa-${escapeHtml(q.id)}">Agregar</button>
      </div>
    </div>
  `;
}

/**
 * renderScopePicker - Render the grouped scope checkboxes of Step 3.
 */
export function renderScopePicker(): string {
  return SCOPE_GROUPS.map(group => `
    <div class="card" style="background:var(--bg2);">
      <h3 style="margin-top:0;display:flex;align-items:center;gap:8px;">
        ${escapeHtml(group.label)}
        <button type="button" class="secondary kb-scope-group-toggle" data-group="${escapeHtml(group.id)}" style="font-size:0.75rem;padding:4px 10px;">Todos</button>
      </h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;">
        ${group.scopes.map(scope => `
          <label class="checkbox-label" style="margin-bottom:0;">
            <input type="checkbox" name="kb_scope" value="${escapeHtml(scope)}" data-group="${escapeHtml(group.id)}">
            ${escapeHtml(SCOPE_LABELS[scope] || scope)}
          </label>
        `).join('')}
      </div>
    </div>
  `).join('');
}

/**
 * renderKbForm - Render the structured KB form fields of Step 2 (empty; the JS
 * prefills values from GET /admin/api/knowledge/base).
 */
export function renderKbForm(): string {
  return KB_FIELDS.map(f => `
    <div class="kb-field" data-field="${escapeHtml(f.key)}">
      <label for="kb-field-${escapeHtml(f.key)}">${escapeHtml(f.label)}
        <span class="kb-field-status" data-status-for="${escapeHtml(f.key)}" style="font-weight:normal;font-size:0.8rem;color:var(--warning);"></span>
      </label>
      <p style="color:var(--muted);font-size:0.85rem;margin:-8px 0 10px;">${escapeHtml(f.help)}</p>
      ${f.multiline
        ? `<textarea id="kb-field-${escapeHtml(f.key)}" rows="${f.key === 'forbidden_phrases' ? 4 : 5}"></textarea>`
        : `<input type="text" id="kb-field-${escapeHtml(f.key)}">`}
    </div>
  `).join('');
}

/**
 * knowledgeNav - Menu descriptor so the backend agent can wire the sidebar
 * entry without guessing labels or icons.
 */
export const knowledgeNav = {
  id: 'knowledge',
  href: '/admin/knowledge',
  label: 'Conocimiento',
  description: 'Base de conocimiento de marca y fábrica de prompts validados',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
};

const STEPS = [
  { n: 1, id: 'fuentes', label: 'Fuentes' },
  { n: 2, id: 'revisar', label: 'Revisar conocimiento' },
  { n: 3, id: 'generar', label: 'Generar prompts' },
  { n: 4, id: 'activar', label: 'Validar y activar' },
];

/**
 * renderKnowledgePage - Render the full /admin/knowledge wizard page.
 * @param user - Authenticated user context for the shared layout (optional so
 *   the function can be smoke-tested without a session).
 * @returns Complete HTML document string.
 */
export function renderKnowledgePage(user?: { username: string; role: string }): string {
  const stepNav = `
    <nav class="kb-step-nav" aria-label="Pasos del wizard">
      ${STEPS.map(s => `
        <a href="#kb-step-${s.id}" class="kb-step-link" data-step="kb-step-${s.id}" style="flex:1;text-align:center;padding:10px 4px;border-bottom:3px solid var(--border);opacity:0.5;text-decoration:none;color:inherit;display:block;">
          <strong>${s.n}</strong><br><small>${escapeHtml(s.label)}</small>
        </a>
      `).join('')}
    </nav>
  `;

  return layout('Conocimiento de marca', `
    <style>${wizardCss()}</style>
    <style>
      .kb-step-nav { display:flex; justify-content:space-between; margin-bottom:24px; gap:8px; }
      .kb-step-link.active { opacity:1 !important; border-bottom-color:var(--primary) !important; }
      .kb-missing-mark { background:rgba(245,158,11,0.15); color:var(--warning); border:1px solid rgba(245,158,11,0.3); padding:4px 10px; border-radius:999px; font-size:0.75rem; font-weight:600; }
      .kb-score-badge { display:inline-block; padding:4px 12px; border-radius:999px; font-size:0.85rem; font-weight:700; }
      .kb-score-badge.kb-score-green { background:rgba(34,197,94,0.15); color:var(--success); border:1px solid rgba(34,197,94,0.3); }
      .kb-score-badge.kb-score-yellow { background:rgba(245,158,11,0.15); color:var(--warning); border:1px solid rgba(245,158,11,0.3); }
      .kb-score-badge.kb-score-red { background:rgba(239,68,68,0.15); color:var(--danger); border:1px solid rgba(239,68,68,0.3); }
      .kb-prompt-card { border:1px solid var(--border); border-radius:12px; padding:18px; margin-bottom:18px; background:var(--card-bg); }
      .kb-checklist-item { display:flex; gap:8px; align-items:flex-start; margin-bottom:6px; font-size:0.9rem; }
      .kb-diff-col { flex:1; min-width:0; }
      .kb-diff-col pre { white-space:pre-wrap; word-break:break-word; max-height:420px; overflow:auto; }
      details.kb-help { margin:10px 0; border:1px solid var(--border); border-radius:8px; padding:10px 14px; background:var(--bg2); }
      details.kb-help summary { cursor:pointer; font-weight:600; color:var(--cyan); }
      details.kb-help div { margin-top:8px; color:var(--muted); font-size:0.9rem; }
      @media (max-width:700px) { .kb-diff-wrap { flex-direction:column !important; } }
    </style>

    <section class="hero">
      ${backButton('/admin', 'Volver al panel')}
      <h1>Conocimiento de marca</h1>
      <p>Enseñale a la IA quién es tu empresa y generá prompts siempre correctos, validados antes de activarse.</p>
    </section>

    <div id="kb-toast" class="alert" role="status" aria-live="polite" style="display:none;"></div>

    ${stepNav}

    <!-- ============================== STEP 1: FUENTES ============================== -->
    <section id="kb-step-fuentes" class="card kb-step-section" aria-labelledby="kb-h-fuentes">
      <h2 id="kb-h-fuentes">Paso 1: Fuentes</h2>
      <p style="color:var(--muted);">Cargá todo lo que la IA necesita saber de tu empresa. Cada fuente queda guardada y después se consolida en el paso 2.</p>

      ${infoBox('info', '¿Cómo funciona?', `
        <ol class="wizard-step-instructions">
          <li>Agregá fuentes en esta pantalla (sitio web, archivos, preguntas guiadas, tus posts).</li>
          <li>En el <strong>paso 2</strong> la IA consolida todo en una ficha única de marca que podés corregir a mano.</li>
          <li>En los <strong>pasos 3 y 4</strong> generás los prompts desde esa ficha, los probás y recién ahí los activás.</li>
        </ol>
      `)}

      <h3>Sitio web</h3>
      <p style="color:var(--muted);font-size:0.9rem;">Pegá la URL de tu sitio. El sistema recorre hasta <strong>10 páginas del mismo dominio</strong> y extrae el texto.</p>
      <details class="kb-help"><summary>¿Qué páginas lee?</summary>
        <div>Empieza por la página principal y sigue los enlaces internos del mismo dominio (servicios, nosotros, contacto, blog), hasta un máximo de 10 páginas. No lee sitios de terceros ni formularios.</div>
      </details>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <input type="url" id="kb-website-url" placeholder="https://www.tuempresa.com" style="flex:1;min-width:240px;margin-bottom:0;" aria-label="URL del sitio web">
        <button type="button" id="kb-add-website">Agregar sitio</button>
      </div>

      <h3 style="margin-top:28px;">Archivos PDF / DOCX</h3>
      <p style="color:var(--muted);font-size:0.9rem;">Subí presentaciones, manuales de marca, catálogos o propuestas comerciales. El sistema extrae el texto automáticamente.</p>
      <details class="kb-help"><summary>¿Qué archivos funcionan mejor?</summary>
        <div>PDFs con texto seleccionable (no escaneados como imagen) y documentos Word (.docx). Mientras más describan tu forma de hablar (propuestas reales, presentaciones), mejor aprende el tono.</div>
      </details>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input type="file" id="kb-file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" aria-label="Archivo PDF o DOCX">
        <button type="button" id="kb-upload-file" class="secondary">${icon('upload', 16)} Subir archivo</button>
      </div>

      <h3 style="margin-top:28px;">Preguntas guiadas</h3>
      <p style="color:var(--muted);font-size:0.9rem;">Respondé en tus propias palabras. Cada respuesta se guarda como una fuente de conocimiento.</p>
      ${QA_QUESTIONS.map(renderQaQuestionBlock).join('')}

      <h3 style="margin-top:28px;">Tus posts publicados</h3>
      <p style="color:var(--muted);font-size:0.9rem;">Incluí todo lo que ya publicaste en redes desde este panel: la IA aprende tu voz real.</p>
      <label class="checkbox-label">
        <input type="checkbox" id="kb-social-toggle">
        Incluir mis posts publicados como fuente
      </label>
      <div style="margin-top:10px;">
        <button type="button" id="kb-add-social" class="secondary">Agregar posts publicados</button>
      </div>

      <h3 style="margin-top:28px;">Fuentes cargadas <span id="kb-sources-count" class="badge default">0</span></h3>
      <div class="table-wrap"><table>
        <thead>
          <tr><th>Tipo</th><th>Contenido</th><th>Estado</th><th>Agregada</th><th></th></tr>
        </thead>
        <tbody id="kb-sources-body">
          <tr><td colspan="5" style="color:var(--muted);text-align:center;">Cargando fuentes…</td></tr>
        </tbody>
      </table></div>
    </section>

    <!-- ============================== STEP 2: REVISAR KB ============================== -->
    <section id="kb-step-revisar" class="card kb-step-section" style="margin-top:24px;" aria-labelledby="kb-h-revisar">
      <h2 id="kb-h-revisar">Paso 2: Revisar conocimiento</h2>
      <p style="color:var(--muted);">Esta es la ficha de tu marca que la IA usa para escribir. Todo lo que esté <span class="kb-missing-mark">[COMPLETAR]</span> conviene completarlo antes de generar prompts.</p>

      <details class="kb-help"><summary>¿De dónde sale esta información?</summary>
        <div>La IA la consolidó desde las fuentes del paso 1. Podés editar cualquier campo a mano: lo que guardes acá es lo que manda. El botón <strong>Consolidar con IA</strong> vuelve a procesar todas las fuentes y rellena los campos que falten.</div>
      </details>

      <div id="kb-base-status" style="margin-bottom:14px;"></div>
      <form id="kb-base-form">
        ${renderKbForm()}
        <div class="actions" style="margin-top:18px;">
          <button type="submit">Guardar conocimiento</button>
          <button type="button" id="kb-build" class="secondary">🔍 Consolidar con IA</button>
        </div>
      </form>
    </section>

    <!-- ============================== STEP 3: GENERAR PROMPTS ============================== -->
    <section id="kb-step-generar" class="card kb-step-section" style="margin-top:24px;" aria-labelledby="kb-h-generar">
      <h2 id="kb-h-generar">Paso 3: Generar prompts</h2>
      <p style="color:var(--muted);">Elegí para qué ámbitos generar prompts. Cada uno se arma con la ficha de marca del paso 2 más un template probado.</p>

      <details class="kb-help"><summary>¿Qué es un "ámbito" (scope)?</summary>
        <div>Cada prompt que usa el sistema: los maestros (sistema, imagen, video, audio, community) y uno por cada red social o formato de contenido. Generás solo los que uses.</div>
      </details>

      ${renderScopePicker()}

      <div class="actions" style="margin-top:16px;">
        <button type="button" id="kb-generate">Generar</button>
      </div>
      <div id="kb-generate-status" style="margin-top:12px;"></div>
      <div id="kb-prompts" style="margin-top:20px;"></div>
    </section>

    <!-- ============================== STEP 4: VALIDAR Y ACTIVAR ============================== -->
    <section id="kb-step-activar" class="card kb-step-section" style="margin-top:24px;" aria-labelledby="kb-h-activar">
      <h2 id="kb-h-activar">Paso 4: Validar y activar</h2>
      <p style="color:var(--muted);">Antes de que un prompt empiece a usarse, probalo: la IA genera contenidos de muestra y los puntúa contra tu ficha de marca. Recién cuando el score te convenza, activalo.</p>

      ${infoBox('warning', 'Ojo al activar', `
        Al activar un prompt, <strong>reemplaza al anterior en todo el sistema</strong>. La versión anterior queda guardada en el historial y podés restaurarla en cualquier momento.
      `)}

      <div id="kb-activate-hint" style="color:var(--muted);margin-bottom:14px;">Generá prompts en el paso 3 para poder validarlos y activarlos acá.</div>
      <div id="kb-activation-list"></div>
    </section>

    <script>
      (function() {
        var API = '/admin/api/knowledge';
        var SCOPE_LABELS = ${JSON.stringify(SCOPE_LABELS)};
        var SOURCE_TYPE_LABELS = ${JSON.stringify(SOURCE_TYPE_LABELS)};
        var toastEl = document.getElementById('kb-toast');
        var promptDrafts = {};   // scope -> content edited by the user

        // ---------- shared helpers ----------
        function esc(s) {
          return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
        }
        function csrf() {
          var m = document.cookie.match(/csrf_token=([^;]+)/);
          return m ? decodeURIComponent(m[1]) : '';
        }
        function toast(msg, isError) {
          if (!toastEl) return;
          toastEl.textContent = msg || '';
          toastEl.className = 'alert ' + (isError ? 'error' : 'success');
          toastEl.style.display = msg ? 'block' : 'none';
          if (msg) toastEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        async function api(path, options) {
          var opts = options || {};
          var init = {
            method: opts.method || 'GET',
            headers: {},
          };
          if (opts.body !== undefined) {
            init.headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(opts.body);
          }
          init.headers['x-csrf-token'] = csrf();
          var res = await fetch(API + path, init);
          var data = null;
          try { data = await res.json(); } catch (e) { data = null; }
          if (!res.ok || (data && data.success === false)) {
            throw new Error((data && (data.error || data.message)) || ('Error ' + res.status));
          }
          return data || {};
        }
        function debounce(fn, ms) {
          var t;
          return function() { clearTimeout(t); t = setTimeout(fn, ms); };
        }

        // ---------- step navigation highlight ----------
        var stepLinks = document.querySelectorAll('.kb-step-link');
        function activateStep(id) {
          stepLinks.forEach(function(l) {
            l.classList.toggle('active', l.getAttribute('data-step') === id);
          });
        }
        stepLinks.forEach(function(l) {
          l.addEventListener('click', function() { activateStep(l.getAttribute('data-step')); });
        });
        if ('IntersectionObserver' in window) {
          var obs = new IntersectionObserver(function(entries) {
            entries.forEach(function(e) {
              if (e.isIntersecting) activateStep(e.target.id);
            });
          }, { rootMargin: '-40% 0px -50% 0px' });
          document.querySelectorAll('.kb-step-section').forEach(function(s) { obs.observe(s); });
        }

        // ---------- STEP 1: sources ----------
        var sourcesBody = document.getElementById('kb-sources-body');
        var sourcesCount = document.getElementById('kb-sources-count');

        function sourceTypeBadge(type) {
          var label = SOURCE_TYPE_LABELS[type] || type || 'Fuente';
          var cls = type === 'website' ? 'default' : type === 'qa' ? 'ollama' : type === 'social' ? 'approved' : 'published';
          return '<span class="badge ' + cls + '">' + esc(label) + '</span>';
        }
        function statusBadge(status) {
          var s = String(status || 'pending');
          var ok = s === 'extracted' || s === 'ready' || s === 'done' || s === 'active';
          var cls = ok ? 'approved' : s === 'error' || s === 'failed' ? 'rejected' : 'pending';
          return '<span class="badge ' + cls + '">' + esc(s) + '</span>';
        }
        function renderSources(sources) {
          if (!sources.length) {
            sourcesBody.innerHTML = '<tr><td colspan="5" style="color:var(--muted);text-align:center;">Todavía no cargaste fuentes. Empezá por tu sitio web o las preguntas guiadas.</td></tr>';
          } else {
            sourcesBody.innerHTML = sources.map(function(s) {
              var uri = s.uri || '';
              var preview = uri.length > 90 ? uri.slice(0, 90) + '…' : uri;
              var when = s.created_at ? new Date(s.created_at).toLocaleString('es-AR') : '-';
              return '<tr>' +
                '<td>' + sourceTypeBadge(s.type) + '</td>' +
                '<td style="max-width:340px;word-break:break-word;">' + esc(preview) + (s.extracted_text ? ' <small style="color:var(--muted);">(' + String(s.extracted_text).length + ' caracteres extraídos)</small>' : '') + '</td>' +
                '<td>' + statusBadge(s.status) + '</td>' +
                '<td>' + esc(when) + '</td>' +
                '<td class="actions"><button type="button" class="danger kb-source-delete" data-id="' + esc(s.id) + '">Eliminar</button></td>' +
              '</tr>';
            }).join('');
          }
          sourcesCount.textContent = String(sources.length);
        }
        async function loadSources() {
          try {
            var data = await api('/sources');
            renderSources(data.sources || (Array.isArray(data) ? data : []));
          } catch (err) {
            sourcesBody.innerHTML = '<tr><td colspan="5" style="color:var(--danger);text-align:center;">No se pudieron cargar las fuentes: ' + esc(err.message) + '</td></tr>';
          }
        }
        sourcesBody.addEventListener('click', async function(e) {
          var btn = e.target.closest('.kb-source-delete');
          if (!btn) return;
          if (!(await confirmDialog({ message: '¿Eliminar esta fuente? El conocimiento consolidado no se toca hasta que vuelvas a consolidar.', danger: true }))) return;
          btn.disabled = true;
          try {
            await api('/sources/' + encodeURIComponent(btn.getAttribute('data-id')), { method: 'DELETE' });
            toast('Fuente eliminada.');
            loadSources();
          } catch (err) {
            toast(err.message, true);
            btn.disabled = false;
          }
        });

        document.getElementById('kb-add-website').addEventListener('click', async function() {
          var input = document.getElementById('kb-website-url');
          var uri = input.value.trim();
          if (!uri) return toast('Ingresá la URL de tu sitio.', true);
          if (!/^https?:\\/\\//i.test(uri)) uri = 'https://' + uri;
          this.disabled = true;
          try {
            await api('/sources', { method: 'POST', body: { type: 'website', uri: uri } });
            toast('Sitio agregado. El crawler va a extraer hasta 10 páginas del dominio.');
            input.value = '';
            loadSources();
          } catch (err) {
            toast(err.message, true);
          } finally {
            this.disabled = false;
          }
        });

        document.getElementById('kb-upload-file').addEventListener('click', async function() {
          var fileInput = document.getElementById('kb-file');
          var file = fileInput.files && fileInput.files[0];
          if (!file) return toast('Elegí un archivo PDF o DOCX primero.', true);
          var isPdf = /\\.pdf$/i.test(file.name);
          var isDocx = /\\.docx$/i.test(file.name);
          if (!isPdf && !isDocx) return toast('Solo se aceptan archivos .pdf o .docx.', true);
          this.disabled = true;
          var original = this.innerHTML;
          this.textContent = 'Subiendo…';
          try {
            var form = new FormData();
            form.append('file', file);
            form.append('type', isPdf ? 'pdf' : 'docx');
            var res = await fetch(API + '/sources', { method: 'POST', body: form, headers: { 'x-csrf-token': csrf() } });
            var data = await res.json().catch(function() { return null; });
            if (!res.ok || (data && data.success === false)) {
              throw new Error((data && (data.error || data.message)) || ('Error ' + res.status));
            }
            toast('Archivo subido. El texto se extrae automáticamente.');
            fileInput.value = '';
            loadSources();
          } catch (err) {
            toast(err.message, true);
          } finally {
            this.disabled = false;
            this.innerHTML = original;
          }
        });

        document.querySelectorAll('.kb-qa-add').forEach(function(btn) {
          btn.addEventListener('click', async function() {
            var input = document.getElementById(btn.getAttribute('data-input'));
            var answer = input.value.trim();
            if (!answer) return toast('Escribí una respuesta antes de agregar.', true);
            btn.disabled = true;
            try {
              await api('/sources', { method: 'POST', body: { type: 'qa', uri: btn.getAttribute('data-question'), extracted_text: answer } });
              toast('Respuesta agregada como fuente.');
              input.value = '';
              loadSources();
            } catch (err) {
              toast(err.message, true);
            } finally {
              btn.disabled = false;
            }
          });
        });

        document.getElementById('kb-add-social').addEventListener('click', async function() {
          var toggle = document.getElementById('kb-social-toggle');
          if (!toggle.checked) return toast('Activá primero el casillero "Incluir mis posts publicados".', true);
          this.disabled = true;
          try {
            await api('/sources', { method: 'POST', body: { type: 'social' } });
            toast('Posts publicados agregados como fuente.');
            loadSources();
          } catch (err) {
            toast(err.message, true);
          } finally {
            this.disabled = false;
          }
        });

        // ---------- STEP 2: knowledge base ----------
        var KB_FIELDS = ${JSON.stringify(KB_FIELDS.map(f => f.key))};

        function fieldValue(key, base) {
          var v = base ? base[key] : '';
          if (key === 'forbidden_phrases' && Array.isArray(v)) return v.join('\\n');
          return v == null ? '' : String(v);
        }
        function fillBaseForm(base) {
          KB_FIELDS.forEach(function(key) {
            var el = document.getElementById('kb-field-' + key);
            var status = document.querySelector('[data-status-for="' + key + '"]');
            if (!el) return;
            var v = fieldValue(key, base);
            el.value = v;
            var missing = !v.trim() || v.indexOf('[COMPLETAR]') !== -1;
            if (status) status.textContent = missing ? ' [COMPLETAR]' : '';
          });
          var statusEl = document.getElementById('kb-base-status');
          if (statusEl && base && base.status) {
            var isActive = base.status === 'active';
            statusEl.innerHTML = '<span class="badge ' + (isActive ? 'approved' : 'pending') + '">KB: ' + esc(base.status) + '</span>' +
              (base.updated_at ? ' <small style="color:var(--muted);">última actualización ' + esc(new Date(base.updated_at).toLocaleString('es-AR')) + '</small>' : '');
          }
        }
        async function loadBase() {
          try {
            var data = await api('/base');
            fillBaseForm(data.base || data);
          } catch (err) {
            toast('No se pudo cargar el conocimiento: ' + err.message, true);
          }
        }
        document.getElementById('kb-base-form').addEventListener('submit', async function(e) {
          e.preventDefault();
          var body = {};
          KB_FIELDS.forEach(function(key) {
            var el = document.getElementById('kb-field-' + key);
            if (!el) return;
            body[key] = key === 'forbidden_phrases'
              ? el.value.split('\\n').map(function(l) { return l.trim(); }).filter(Boolean)
              : el.value;
          });
          var btn = this.querySelector('button[type="submit"]');
          btn.disabled = true;
          try {
            await api('/base', { method: 'PUT', body: body });
            toast('Conocimiento guardado.');
            loadBase();
          } catch (err) {
            toast(err.message, true);
          } finally {
            btn.disabled = false;
          }
        });
        document.getElementById('kb-build').addEventListener('click', async function() {
          if (!(await confirmDialog({ title: '¿Consolidar con IA?', message: 'El sistema va a leer todas las fuentes del paso 1 con el LLM configurado y va a rellenar la ficha de marca. Los campos que editaste a mano pueden sobrescribirse si el modelo extrae algo distinto.', danger: false }))) return;
          this.disabled = true;
          var original = this.textContent;
          this.textContent = 'Consolidando… (puede tardar unos minutos)';
          try {
            await api('/build', { method: 'POST', body: {} });
            toast('Consolidación lista. Revisá la ficha y guardá los cambios.');
            loadBase();
          } catch (err) {
            toast(err.message, true);
          } finally {
            this.disabled = false;
            this.textContent = original;
          }
        });

        // ---------- STEP 3: generate ----------
        document.querySelectorAll('.kb-scope-group-toggle').forEach(function(btn) {
          btn.addEventListener('click', function() {
            var group = btn.getAttribute('data-group');
            var boxes = document.querySelectorAll('input[name="kb_scope"][data-group="' + group + '"]');
            var anyUnchecked = Array.prototype.some.call(boxes, function(b) { return !b.checked; });
            boxes.forEach(function(b) { b.checked = anyUnchecked; });
            btn.textContent = anyUnchecked ? 'Ninguno' : 'Todos';
          });
        });

        var promptsWrap = document.getElementById('kb-prompts');
        var generateStatus = document.getElementById('kb-generate-status');

        function renderPromptEditor(scope, content) {
          var card = document.createElement('div');
          card.className = 'kb-prompt-card';
          card.setAttribute('data-scope', scope);
          card.innerHTML =
            '<h3 style="margin-top:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
              '<span class="badge default">' + esc(scope) + '</span> ' + esc(SCOPE_LABELS[scope] || scope) +
              '<span class="kb-score-slot" style="margin-left:auto;"></span>' +
            '</h3>' +
            '<textarea rows="14" aria-label="Prompt ' + esc(SCOPE_LABELS[scope] || scope) + '" style="font-family:monospace;font-size:0.85rem;"></textarea>' +
            '<div class="actions" style="margin-top:10px;flex-wrap:wrap;">' +
              '<button type="button" class="secondary kb-validate-btn">Probar</button>' +
              '<button type="button" class="secondary kb-save-draft-btn">Guardar borrador</button>' +
              '<button type="button" class="kb-activate-btn">Activar</button>' +
              '<button type="button" class="secondary kb-history-btn">Historial</button>' +
            '</div>' +
            '<div class="kb-validation-result" style="margin-top:14px;"></div>' +
            '<div class="kb-history-panel" style="margin-top:14px;display:none;"></div>';
          card.querySelector('textarea').value = content;
          card.querySelector('textarea').addEventListener('input', debounce(function() {
            promptDrafts[scope] = card.querySelector('textarea').value;
          }, 300));
          card.querySelector('.kb-validate-btn').addEventListener('click', function() { validatePrompt(scope, card); });
          card.querySelector('.kb-save-draft-btn').addEventListener('click', function() { saveVersion(scope, card, false); });
          card.querySelector('.kb-activate-btn').addEventListener('click', function() { activatePrompt(scope, card); });
          card.querySelector('.kb-history-btn').addEventListener('click', function() { toggleHistory(scope, card); });
          return card;
        }

        function currentContent(scope, card) {
          return card.querySelector('textarea').value;
        }

        document.getElementById('kb-generate').addEventListener('click', async function() {
          var scopes = Array.prototype.map.call(
            document.querySelectorAll('input[name="kb_scope"]:checked'),
            function(b) { return b.value; }
          );
          if (!scopes.length) return toast('Elegí al menos un ámbito.', true);
          this.disabled = true;
          generateStatus.innerHTML = '<p style="color:var(--muted);">Generando prompts con la ficha de marca…</p>';
          try {
            var data = await api('/factory/generate', { method: 'POST', body: { scopes: scopes } });
            var prompts = data.prompts || {};
            var list = Array.isArray(prompts)
              ? prompts
              : Object.keys(prompts).map(function(k) { return { scope: k, content: prompts[k] }; });
            promptsWrap.innerHTML = '';
            document.getElementById('kb-activation-list').innerHTML = '';
            if (!list.length) {
              generateStatus.innerHTML = '<p style="color:var(--warning);">El backend no devolvió prompts. ¿Consolidaste el conocimiento en el paso 2?</p>';
              return;
            }
            list.forEach(function(item) {
              promptDrafts[item.scope] = item.content || '';
              promptsWrap.appendChild(renderPromptEditor(item.scope, item.content || ''));
            });
            generateStatus.innerHTML = '<p style="color:var(--success);">' + list.length + ' prompt(s) generados. Editá lo que necesites y pasá al paso 4 a validarlos.</p>';
            renderActivationList();
            document.getElementById('kb-step-activar').scrollIntoView({ behavior: 'smooth' });
          } catch (err) {
            generateStatus.innerHTML = '';
            toast(err.message, true);
          } finally {
            this.disabled = false;
          }
        });

        // ---------- STEP 4: validate & activate ----------
        function scoreBadgeHtml(score) {
          var n = Number(score) || 0;
          var cls = n >= 80 ? 'kb-score-green' : n >= 50 ? 'kb-score-yellow' : 'kb-score-red';
          return '<span class="kb-score-badge ' + cls + '">Score: ' + n + '/100</span>';
        }
        function renderChecklistItem(item) {
          var passed = item.passed === true || item.ok === true || item.status === 'ok' || item.status === 'passed';
          var label = item.label || item.name || item.check || 'Chequeo';
          var detail = item.detail || item.message || '';
          return '<div class="kb-checklist-item">' +
            '<span aria-hidden="true">' + (passed ? '✅' : '❌') + '</span>' +
            '<span>' + esc(label) + (detail ? ' <small style="color:var(--muted);">— ' + esc(detail) + '</small>' : '') + '</span>' +
          '</div>';
        }
        function sampleText(s) {
          if (typeof s === 'string') return s;
          return s && (s.content || s.text || s.caption || s.body) || JSON.stringify(s);
        }

        async function validatePrompt(scope, card) {
          var resultEl = card.querySelector('.kb-validation-result');
          var btn = card.querySelector('.kb-validate-btn');
          resultEl.innerHTML = '<p style="color:var(--muted);">Generando contenidos de prueba y puntuando…</p>';
          btn.disabled = true;
          try {
            var data = await api('/validate', { method: 'POST', body: { scope: scope, content: currentContent(scope, card) } });
            var score = typeof data.score === 'number' ? data.score : (data.test_score || 0);
            var checklist = data.checklist || data.checks || [];
            var samples = data.samples || data.test_samples || [];
            var html = '<div style="border-top:1px solid var(--border);padding-top:12px;">' + scoreBadgeHtml(score);
            if (data.summary) html += ' <small style="color:var(--muted);">' + esc(data.summary) + '</small>';
            html += '</div>';
            if (checklist.length) {
              html += '<h4 style="margin:12px 0 8px;">Checklist</h4>' + checklist.map(renderChecklistItem).join('');
            }
            if (samples.length) {
              html += '<details class="kb-help"><summary>Ver ' + samples.length + ' contenido(s) de muestra</summary><div>' +
                samples.map(function(s, i) {
                  return '<div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:8px;background:var(--bg);"><strong style="font-size:0.8rem;color:var(--muted);">Muestra ' + (i + 1) + '</strong><div style="white-space:pre-wrap;margin-top:6px;color:var(--text);">' + esc(sampleText(s)) + '</div></div>';
                }).join('') + '</div></details>';
            }
            var slot = card.querySelector('.kb-score-slot');
            if (slot) slot.innerHTML = scoreBadgeHtml(score);
            resultEl.innerHTML = html;
          } catch (err) {
            resultEl.innerHTML = '<div class="alert error">' + esc(err.message) + '</div>';
          } finally {
            btn.disabled = false;
          }
        }

        async function saveVersion(scope, card, activate, done) {
          var data = await api('/versions', { method: 'POST', body: { scope: scope, content: currentContent(scope, card), status: activate ? 'active' : 'draft' } });
          var version = data.version || data;
          if (activate && version.id) {
            await api('/versions/' + encodeURIComponent(version.id) + '/activate', { method: 'POST', body: {} });
          }
          return version;
        }
        async function saveDraftVersion(scope, card) {
          var btn = card.querySelector('.kb-save-draft-btn');
          btn.disabled = true;
          try {
            var v = await saveVersion(scope, card, false);
            toast('Borrador guardado (' + esc(SCOPE_LABELS[scope] || scope) + ' v' + (v.version || '?') + ').');
          } catch (err) {
            toast(err.message, true);
          } finally {
            btn.disabled = false;
          }
        }
        async function activatePrompt(scope, card) {
          if (!(await confirmDialog({ title: '¿Activar este prompt para "' + (SCOPE_LABELS[scope] || scope) + '"?', message: 'Va a reemplazar al prompt activo actual en todo el sistema. La versión anterior queda en el historial.', danger: false }))) return;
          var btn = card.querySelector('.kb-activate-btn');
          btn.disabled = true;
          try {
            await saveVersion(scope, card, true);
            toast('Prompt "' + (SCOPE_LABELS[scope] || scope) + '" activado.');
            renderActivationList();
            refreshHistory(scope, card);
          } catch (err) {
            toast(err.message, true);
          } finally {
            btn.disabled = false;
          }
        }

        function renderActivationList() {
          var wrap = document.getElementById('kb-activation-list');
          var hint = document.getElementById('kb-activate-hint');
          var scopes = Object.keys(promptDrafts);
          if (!scopes.length) return;
          hint.style.display = 'none';
          wrap.innerHTML = scopes.map(function(scope) {
            return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;border:1px solid var(--border);border-radius:8px;padding:10px 14px;margin-bottom:8px;">' +
              '<strong>' + esc(SCOPE_LABELS[scope] || scope) + '</strong>' +
              '<small style="color:var(--muted);">' + esc(scope) + '</small>' +
              '<span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">' +
                '<button type="button" class="secondary" data-goto-scope="' + esc(scope) + '">Editar / Probar</button>' +
                '<button type="button" data-activate-scope="' + esc(scope) + '">Activar</button>' +
              '</span>' +
            '</div>';
          }).join('');
        }
        document.getElementById('kb-activation-list').addEventListener('click', function(e) {
          var gotoBtn = e.target.closest('[data-goto-scope]');
          if (gotoBtn) {
            var card = promptsWrap.querySelector('[data-scope="' + gotoBtn.getAttribute('data-goto-scope') + '"]');
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
          }
          var actBtn = e.target.closest('[data-activate-scope]');
          if (actBtn) {
            var scope = actBtn.getAttribute('data-activate-scope');
            var card = promptsWrap.querySelector('[data-scope="' + scope + '"]');
            if (card) activatePrompt(scope, card);
          }
        });

        // ---------- version history ----------
        function versionBadge(v) {
          var cls = v.status === 'active' ? 'approved' : v.status === 'archived' ? 'inactive' : 'pending';
          return '<span class="badge ' + cls + '">' + esc(v.status || 'draft') + '</span>';
        }
        function scoreCell(v) {
          if (v.test_score == null && !(v.test_report && typeof v.test_report.score === 'number')) return '<small style="color:var(--muted);">sin probar</small>';
          var score = v.test_score != null ? v.test_score : v.test_report.score;
          return '<span class="badge ' + (score >= 80 ? 'approved' : score >= 50 ? 'pending' : 'rejected') + '">' + score + '/100</span>';
        }
        async function toggleHistory(scope, card) {
          var panel = card.querySelector('.kb-history-panel');
          if (panel.style.display === 'none') {
            panel.style.display = 'block';
            await refreshHistory(scope, card);
          } else {
            panel.style.display = 'none';
          }
        }
        async function refreshHistory(scope, card) {
          var panel = card.querySelector('.kb-history-panel');
          panel.innerHTML = '<p style="color:var(--muted);">Cargando historial…</p>';
          try {
            var data = await api('/versions?scope=' + encodeURIComponent(scope));
            var versions = data.versions || (Array.isArray(data) ? data : []);
            if (!versions.length) {
              panel.innerHTML = '<p style="color:var(--muted);">Todavía no hay versiones guardadas para este ámbito.</p>';
              return;
            }
            var rows = versions.map(function(v) {
              var when = v.created_at ? new Date(v.created_at).toLocaleString('es-AR') : '-';
              return '<tr>' +
                '<td>v' + esc(v.version) + '</td>' +
                '<td>' + esc(when) + '</td>' +
                '<td>' + scoreCell(v) + '</td>' +
                '<td>' + versionBadge(v) + '</td>' +
                '<td class="actions" style="white-space:nowrap;">' +
                  (v.status !== 'active' ? '<button type="button" class="secondary kb-v-activate" data-id="' + esc(v.id) + '" style="padding:4px 10px;font-size:0.8rem;">Activar</button>' : '') +
                  '<button type="button" class="secondary kb-v-rollback" data-id="' + esc(v.id) + '" style="padding:4px 10px;font-size:0.8rem;">Restaurar</button>' +
                '</td>' +
              '</tr>';
            }).join('');
            panel.innerHTML =
              '<h4 style="margin:0 0 8px;">Historial de versiones</h4>' +
              '<div class="table-wrap"><table><thead><tr><th>Versión</th><th>Fecha</th><th>Score</th><th>Estado</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px;">' +
                '<label style="margin-bottom:0;font-size:0.85rem;">Diff entre</label>' +
                '<select class="kb-diff-a" aria-label="Versión A">' + versions.map(function(v) { return '<option value="' + esc(v.id) + '">v' + esc(v.version) + '</option>'; }).join('') + '</select>' +
                '<label style="margin-bottom:0;font-size:0.85rem;">y</label>' +
                '<select class="kb-diff-b" aria-label="Versión B">' + versions.map(function(v) { return '<option value="' + esc(v.id) + '">v' + esc(v.version) + '</option>'; }).join('') + '</select>' +
                '<button type="button" class="secondary kb-diff-btn" style="padding:4px 10px;font-size:0.8rem;">Diff</button>' +
              '</div>' +
              '<div class="kb-diff-result" style="margin-top:10px;"></div>';
            panel.querySelectorAll('.kb-v-activate').forEach(function(btn) {
              btn.addEventListener('click', async function() {
                if (!(await confirmDialog({ message: '¿Activar esta versión? Reemplaza al prompt activo actual.', danger: false }))) return;
                btn.disabled = true;
                try {
                  await api('/versions/' + encodeURIComponent(btn.getAttribute('data-id')) + '/activate', { method: 'POST', body: {} });
                  toast('Versión activada.');
                  refreshHistory(scope, card);
                  renderActivationList();
                } catch (err) {
                  toast(err.message, true);
                  btn.disabled = false;
                }
              });
            });
            panel.querySelectorAll('.kb-v-rollback').forEach(function(btn) {
              btn.addEventListener('click', async function() {
                if (!(await confirmDialog({ message: '¿Restaurar esta versión? Se va a guardar como una versión nueva con este contenido y quedará como borrador para revisar.', danger: false }))) return;
                btn.disabled = true;
                try {
                  await api('/versions/' + encodeURIComponent(btn.getAttribute('data-id')) + '/rollback', { method: 'POST', body: {} });
                  toast('Versión restaurada como borrador.');
                  refreshHistory(scope, card);
                } catch (err) {
                  toast(err.message, true);
                  btn.disabled = false;
                }
              });
            });
            panel.querySelector('.kb-diff-btn').addEventListener('click', async function() {
              var a = panel.querySelector('.kb-diff-a').value;
              var b = panel.querySelector('.kb-diff-b').value;
              var out = panel.querySelector('.kb-diff-result');
              out.innerHTML = '<p style="color:var(--muted);">Calculando diff…</p>';
              try {
                var data = await api('/versions/diff?a=' + encodeURIComponent(a) + '&b=' + encodeURIComponent(b));
                var diff = data.diff !== undefined ? data.diff : data;
                if (typeof diff === 'string') {
                  out.innerHTML = '<pre class="code-block" style="max-height:420px;overflow:auto;white-space:pre-wrap;">' + esc(diff) + '</pre>';
                } else if (diff && (diff.a || diff.a_content || diff.left) && (diff.b || diff.b_content || diff.right)) {
                  var aContent = diff.a_content || (diff.a && diff.a.content) || diff.left || '';
                  var bContent = diff.b_content || (diff.b && diff.b.content) || diff.right || '';
                  out.innerHTML = '<div class="kb-diff-wrap" style="display:flex;gap:12px;">' +
                    '<div class="kb-diff-col"><h5 style="margin:0 0 6px;color:var(--muted);">Versión A</h5><pre class="code-block">' + esc(aContent) + '</pre></div>' +
                    '<div class="kb-diff-col"><h5 style="margin:0 0 6px;color:var(--muted);">Versión B</h5><pre class="code-block">' + esc(bContent) + '</pre></div>' +
                  '</div>';
                } else {
                  out.innerHTML = '<pre class="code-block" style="max-height:420px;overflow:auto;white-space:pre-wrap;">' + esc(JSON.stringify(diff, null, 2)) + '</pre>';
                }
              } catch (err) {
                out.innerHTML = '<div class="alert error">' + esc(err.message) + '</div>';
              }
            });
          } catch (err) {
            panel.innerHTML = '<div class="alert error">' + esc(err.message) + '</div>';
          }
        }

        // ---------- boot ----------
        loadSources();
        loadBase();
      })();
    </script>
  `, user);
}
