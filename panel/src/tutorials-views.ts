/**
 * tutorials-views.ts - Server-side HTML for the video tutorial system.
 *
 * Renders the tutorial library grid, the video player page with a progress bar,
 * and the admin CRUD form. All pages use the standalone help layout (no panel
 * sidebar) so the content can use the full browser width; the panel links here
 * with target="_blank". All UI text is in Spanish.
 */

import { escapeHtml, backButton } from './views';
import { helpStandaloneLayout } from './help-layout';
import type { VideoTutorial } from './tutorials';
import { formatDuration } from './tutorials';

/**
 * Render the public tutorial library grid.
 */
export function tutorialLibraryPage(
  user: { username: string; role: string },
  tutorials: VideoTutorial[],
  progressMap: Map<number, number>,
  message?: string,
  isError = false
): string {
  const cards = tutorials.map((t) => {
    const progress = progressMap.get(t.id) ?? 0;
    const completed = progress >= 100;
    const thumbnail = t.thumbnail_url || '/static/placeholder-video.webp';
    return `
      <article class="tutorial-card ${completed ? 'completed' : ''}" data-category="${escapeHtml(t.category)}">
        <a href="/admin/tutorials/${t.id}" class="tutorial-card-link">
          <div class="tutorial-thumbnail">
            <img src="${escapeHtml(thumbnail)}" alt="${escapeHtml(t.title)}" loading="lazy">
            <span class="tutorial-duration">${escapeHtml(formatDuration(t.duration_seconds))}</span>
          </div>
          <div class="tutorial-meta">
            <span class="badge default">${escapeHtml(t.category)}</span>
            ${completed ? '<span class="badge approved">Completado</span>' : ''}
          </div>
          <h3>${escapeHtml(t.title)}</h3>
          <p>${escapeHtml(t.description || '')}</p>
          <div class="tutorial-progress-mini">
            <div class="tutorial-progress-track"><div class="tutorial-progress-fill" style="--progress:${progress}%"></div></div>
            <span>${progress}%</span>
          </div>
        </a>
      </article>
    `;
  }).join('');

  return helpStandaloneLayout('Biblioteca de tutoriales', `
    <style>
      .tutorial-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 20px; }
      .tutorial-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-card); overflow: hidden; transition: transform .15s ease, box-shadow .15s ease; }
      .tutorial-card:hover { transform: translateY(-3px); box-shadow: var(--shadow-card); }
      .tutorial-card.completed { border-color: var(--success); }
      .tutorial-card-link { display: block; color: inherit; text-decoration: none; padding: 16px; }
      .tutorial-thumbnail { position: relative; border-radius: 12px; overflow: hidden; margin-bottom: 12px; aspect-ratio: 16/9; background: var(--bg2); }
      .tutorial-thumbnail img { width: 100%; height: 100%; object-fit: cover; }
      .tutorial-duration { position: absolute; bottom: 8px; right: 8px; background: rgba(0,0,0,0.7); color: #fff; font-size: .75rem; padding: 2px 8px; border-radius: 6px; }
      .tutorial-meta { display: flex; gap: 8px; margin-bottom: 8px; }
      .tutorial-card h3 { margin: 0 0 6px; font-size: 1rem; color: var(--cyan); }
      .tutorial-card p { margin: 0; color: var(--muted); font-size: .9rem; line-height: 1.4; }
      .tutorial-progress-mini { display: flex; align-items: center; gap: 10px; margin-top: 12px; }
      .tutorial-progress-track { flex: 1; height: 6px; background: var(--border); border-radius: 3px; overflow: hidden; }
      .tutorial-progress-fill { width: var(--progress); height: 100%; background: linear-gradient(90deg, var(--cyan), var(--brand-primary)); }
    </style>
    <section class="hero">
      ${backButton('/admin/help', 'Volver a ayuda')}
      <h1>Biblioteca de tutoriales</h1>
      <p>Aprendé a usar Reteia con videos cortos organizados por tema.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      ${tutorials.length ? `<div class="tutorial-grid">${cards}</div>` : '<p>No hay tutoriales disponibles.</p>'}
    </div>
  `, {
    wide: true,
    backHref: '/admin/help',
    backLabel: 'Volver a ayuda',
  });
}

/**
 * Render the video player page for a single tutorial.
 */
export function tutorialPlayerPage(
  user: { username: string; role: string },
  tutorial: VideoTutorial,
  progressPct: number,
  message?: string
): string {
  const completed = progressPct >= 100;
  return helpStandaloneLayout(tutorial.title, `
    <style>
      .player-wrap { background: #000; border-radius: var(--radius-card); overflow: hidden; margin-bottom: 20px; }
      .player-wrap video { width: 100%; display: block; }
      .tutorial-progress { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 20px; }
      .tutorial-progress-label { display: flex; justify-content: space-between; font-size: .9rem; margin-bottom: 8px; }
      .tutorial-progress-bar { height: 10px; background: var(--border); border-radius: 5px; overflow: hidden; }
      .tutorial-progress-bar > div { width: var(--progress); height: 100%; background: linear-gradient(90deg, var(--cyan), var(--brand-primary)); transition: width .2s ease; }
    </style>
    <section class="hero">
      ${backButton('/admin/tutorials', 'Volver a la biblioteca')}
      <h1>${escapeHtml(tutorial.title)}</h1>
      <p>${escapeHtml(tutorial.description || '')}</p>
    </section>
    ${message ? `<div class="alert success">${escapeHtml(message)}</div>` : ''}
    <div class="player-wrap">
      <video id="tutorial-video" src="${escapeHtml(tutorial.video_url)}" poster="${escapeHtml(tutorial.thumbnail_url || '')}" controls playsinline preload="metadata"
        data-tutorial-id="${tutorial.id}" data-duration="${tutorial.duration_seconds}">
        Tu navegador no soporta video HTML5.
      </video>
    </div>
    <div class="tutorial-progress">
      <div class="tutorial-progress-label">
        <span>Progreso</span>
        <span id="progress-text">${progressPct}%${completed ? ' · Completado' : ''}</span>
      </div>
      <div class="tutorial-progress-bar"><div id="progress-fill" style="--progress:${progressPct}%"></div></div>
    </div>
    <script>
      (function(){
        const video = document.getElementById('tutorial-video');
        if (!video) return;
        const id = video.dataset.tutorialId;
        const fill = document.getElementById('progress-fill');
        const text = document.getElementById('progress-text');
        let lastPct = -1;
        function updateBar(pct) {
          fill.style.setProperty('--progress', pct + '%');
          text.textContent = pct + '%' + (pct >= 100 ? ' · Completado' : '');
        }
        function report(pct) {
          if (Math.abs(pct - lastPct) < 5 && pct < 100) return;
          lastPct = pct;
          fetch('/admin/api/tutorials/' + id + '/progress', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ progress_pct: pct })
          }).catch(() => {});
        }
        video.addEventListener('timeupdate', function() {
          if (!video.duration || !isFinite(video.duration)) return;
          const pct = Math.round((video.currentTime / video.duration) * 100);
          updateBar(pct);
          report(pct);
        });
        video.addEventListener('ended', function() {
          updateBar(100);
          report(100);
        });
      })();
    </script>
  `, {
    wide: true,
    backHref: '/admin/tutorials',
    backLabel: 'Volver a la biblioteca',
  });
}

/**
 * Render the admin create/edit form for a video tutorial.
 */
export function tutorialAdminFormPage(
  user: { username: string; role: string },
  options: {
    tutorial?: VideoTutorial;
    error?: string;
    message?: string;
    isError?: boolean;
  } = {}
): string {
  const { tutorial, error, message, isError } = options;
  const isEdit = !!tutorial;
  const title = isEdit ? 'Editar tutorial' : 'Nuevo tutorial';
  const action = isEdit ? `/admin/tutorials/${tutorial!.id}/edit` : '/admin/tutorials';

  return helpStandaloneLayout(title, `
    <section class="hero">
      ${backButton('/admin/tutorials', 'Volver a tutoriales')}
      <h1>${title}</h1>
      <p>${isEdit ? 'Actualizá los datos del tutorial.' : 'Cargá un nuevo video tutorial para la biblioteca.'}</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    ${error ? `<div class="alert error">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      <form method="POST" action="${action}">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px;">
          <div>
            <label>Título *</label>
            <input type="text" name="title" value="${escapeHtml(tutorial?.title || '')}" required placeholder="Ej: Cómo programar una publicación">
          </div>
          <div>
            <label>Categoría *</label>
            <input type="text" name="category" value="${escapeHtml(tutorial?.category || 'general')}" required placeholder="general, contenido, analytics...">
          </div>
          <div>
            <label>Duración (segundos) *</label>
            <input type="number" name="duration_seconds" value="${tutorial?.duration_seconds ?? ''}" required min="0" placeholder="120">
          </div>
          <div>
            <label>Orden *</label>
            <input type="number" name="sort_order" value="${tutorial?.sort_order ?? 0}" required placeholder="0">
          </div>
        </div>

        <label>Descripción</label>
        <textarea name="description" rows="3" placeholder="Resumen del contenido del video">${escapeHtml(tutorial?.description || '')}</textarea>

        <label>URL del video *</label>
        <input type="url" name="video_url" value="${escapeHtml(tutorial?.video_url || '')}" required placeholder="https://...">

        <label>URL de la miniatura</label>
        <input type="url" name="thumbnail_url" value="${escapeHtml(tutorial?.thumbnail_url || '')}" placeholder="https://...">

        <label style="display: flex; align-items: center; gap: 8px; margin-top: 8px;">
          <input type="checkbox" name="is_active" ${tutorial?.is_active ? 'checked' : ''}>
          Activo
        </label>

        <div class="actions">
          <button type="submit">${isEdit ? 'Guardar cambios' : 'Crear tutorial'}</button>
          <a href="/admin/tutorials"><button type="button" class="secondary">Cancelar</button></a>
        </div>
      </form>
    </div>
  `, {
    backHref: '/admin/tutorials',
    backLabel: 'Volver a tutoriales',
  });
}
