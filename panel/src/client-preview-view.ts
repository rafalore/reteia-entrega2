import type { Draft, PublicationFeedback } from './db';
import { getBrand, getBrandColors } from './brand';
import { isWhiteLabelEnabled } from './white-label';
import { renderDraftBody } from './html-utils';

function escapeHtml(text: string): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function publicPathToStatic(path: string): string {
  if (!path) return path;
  if (path.startsWith('public/')) return path.replace(/^public\//, '/static/');
  if (path.startsWith('/public/')) return path.replace(/^\/public\//, '/static/');
  return path;
}

export function clientPreviewPage(
  draft: Draft,
  token: string,
  message?: string,
  isError = false,
  options: {
    feedback?: PublicationFeedback[];
    scheduledAt?: string | null;
    networks?: string[];
    whiteLabel?: boolean;
  } = {}
): string {
  const brand = getBrand();
  const colors = getBrandColors();
  const whiteLabel = options.whiteLabel ?? isWhiteLabelEnabled();
  const networks = options.networks?.length ? options.networks : ['linkedin', 'twitter', 'instagram', 'facebook', 'bluesky'];
  const feedbackHistory = options.feedback ?? [];
  const scheduledAt = options.scheduledAt ?? null;

  const plainContent = (draft.content || '').replace(/#\w+/g, '').trim();
  const words = plainContent.split(/\s+/).filter(Boolean).length;
  const keywords = String(draft.keywords || '').split(',').map(k => k.trim()).filter(Boolean);
  const contentHashtags = (draft.content?.match(/#\w+/g) || []).slice(0, 5);
  const suggestedHashtags = contentHashtags.length
    ? contentHashtags
    : keywords.slice(0, 5).map(k => `#${k.replace(/\s+/g, '')}`);

  const statusLabel: Record<string, string> = {
    pending: 'Pendiente de aprobación',
    approved: 'Aprobado',
    rejected: 'Rechazado',
    published: 'Publicado',
  };

  const statusClass: Record<string, string> = {
    pending: 'warning',
    approved: 'approved',
    rejected: 'rejected',
    published: 'approved',
  };

  const networkMeta: Record<string, { label: string; accent: string; limit: number }> = {
    linkedin: { label: 'LinkedIn', accent: '#0a66c2', limit: 300 },
    twitter: { label: 'X / Twitter', accent: '#000000', limit: 280 },
    x: { label: 'X / Twitter', accent: '#000000', limit: 280 },
    instagram: { label: 'Instagram', accent: '#e4405f', limit: 300 },
    facebook: { label: 'Facebook', accent: '#1877f2', limit: 300 },
    facebook_page: { label: 'Facebook', accent: '#1877f2', limit: 300 },
    bluesky: { label: 'Bluesky', accent: '#0560ff', limit: 300 },
    tiktok: { label: 'TikTok', accent: '#000000', limit: 300 },
    pinterest: { label: 'Pinterest', accent: '#bd081c', limit: 300 },
    threads: { label: 'Threads', accent: '#000000', limit: 300 },
    youtube: { label: 'YouTube', accent: '#ff0000', limit: 300 },
    mastodon: { label: 'Mastodon', accent: '#6364ff', limit: 300 },
    google_business: { label: 'Google Business', accent: '#4285f4', limit: 300 },
  };

  function truncate(text: string, limit: number): string {
    if (text.length <= limit) return text;
    return text.slice(0, limit - 1).trim() + '…';
  }

  function initials(name: string): string {
    return name.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'AC';
  }

  function socialCard(network: string): string {
    const meta = networkMeta[network] || { label: network, accent: '#6366f1', limit: 300 };
    const text = truncate(plainContent, meta.limit);
    const date = scheduledAt
      ? new Date(scheduledAt).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })
      : new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
    return `
      <div class="social-card" style="--network-accent: ${meta.accent}">
        <div class="social-header">
          <div class="social-avatar">${initials(brand.company_name)}</div>
          <div class="social-meta">
            <div class="social-name">${escapeHtml(brand.company_name)}</div>
            <div class="social-handle">@${escapeHtml(brand.company_name.toLowerCase().replace(/\s+/g, ''))} · ${date}</div>
          </div>
          <div class="social-network">${escapeHtml(meta.label)}</div>
        </div>
        <div class="social-body">${escapeHtml(text)}</div>
        ${draft.hero_image ? `<div class="social-media"><img src="${escapeHtml(draft.hero_image)}" alt="${escapeHtml(draft.hero_alt || 'Imagen')}" loading="lazy"></div>` : ''}
        <div class="social-hashtags">${suggestedHashtags.map(h => `<span>${escapeHtml(h)}</span>`).join('')}</div>
      </div>
    `;
  }

  const networkTags = networks.map(n => {
    const meta = networkMeta[n] || { label: n, accent: '#6366f1' };
    return `<span class="network-tag" style="--network-accent: ${meta.accent}">${escapeHtml(meta.label)}</span>`;
  }).join('');

  const scheduledHtml = scheduledAt
    ? new Date(scheduledAt).toLocaleString('es-AR')
    : '<span style="color:var(--muted)">Sin fecha programada</span>';

  const feedbackListHtml = feedbackHistory.length
    ? `
      <ul class="feedback-list">
        ${feedbackHistory.map(f => `
          <li class="feedback-item">
            <div class="feedback-meta">${new Date(f.created_at).toLocaleString('es-AR')}</div>
            <div class="feedback-comment">${escapeHtml(f.comment || '')}</div>
          </li>
        `).join('')}
      </ul>
    `
    : '<p style="color:var(--muted)">Todavía no hay comentarios del cliente.</p>';

  const poweredBy = whiteLabel
    ? ''
    : `<div style="margin-top:8px;font-size:0.8rem;opacity:0.7;">Powered by Reteia</div>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(draft.title)} · ${escapeHtml(brand.company_name)}</title>
  <link rel="icon" href="${escapeHtml(publicPathToStatic(brand.favicon_path))}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --brand: ${colors.cyan};
      --brand-bg: ${colors.bg};
      --text: #1f2937;
      --muted: #6b7280;
      --border: #e5e7eb;
      --card: #ffffff;
      --success: ${colors.success};
      --warning: ${colors.warning};
      --danger: ${colors.danger};
      --bg: #f9fafb;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
    }
    .preview-header {
      background: var(--brand-bg);
      color: #fff;
      padding: 24px 20px;
      border-bottom: 3px solid var(--brand);
    }
    .preview-header-inner {
      max-width: 960px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .preview-header img { max-height: 36px; }
    .preview-header .brand-name {
      font-weight: 700;
      font-size: 1.15rem;
    }
    .container {
      max-width: 960px;
      margin: 0 auto;
      padding: 28px 20px 48px;
    }
    .alert {
      padding: 14px 18px;
      border-radius: 10px;
      margin-bottom: 20px;
      font-weight: 500;
    }
    .alert.success { background: #d1fae5; color: #065f46; }
    .alert.error { background: #fee2e2; color: #991b1b; }
    .alert.warning { background: #fef3c7; color: #92400e; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px;
      margin-bottom: 20px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }
    .card h2 {
      margin: 0 0 14px;
      font-size: 1.15rem;
      font-weight: 700;
    }
    .hero-image {
      width: 100%;
      max-height: 360px;
      object-fit: cover;
      border-radius: 12px;
      margin-bottom: 20px;
    }
    .draft-title {
      font-size: 1.7rem;
      font-weight: 700;
      margin: 0 0 16px;
      line-height: 1.25;
    }
    .draft-content {
      color: #374151;
      font-size: 1rem;
    }
    .draft-content img { max-width: 100%; border-radius: 8px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 14px;
    }
    .meta-item {
      background: #f3f4f6;
      border-radius: 10px;
      padding: 12px 14px;
    }
    .meta-item strong {
      display: block;
      font-size: 0.75rem;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.03em;
      margin-bottom: 4px;
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 600;
    }
    .badge.approved { background: #d1fae5; color: #065f46; }
    .badge.warning { background: #fef3c7; color: #92400e; }
    .badge.rejected { background: #fee2e2; color: #991b1b; }
    .badge.info { background: #e0e7ff; color: #3730a3; }
    .network-tags { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
    .network-tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 600;
      background: #fff;
      border: 1px solid var(--network-accent);
      color: var(--network-accent);
    }
    .network-tag::before {
      content: '';
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--network-accent);
    }
    .social-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
    }
    .social-card {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
      border-top: 3px solid var(--network-accent);
    }
    .social-header {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    .social-avatar {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: var(--brand-bg);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 0.85rem;
      flex-shrink: 0;
    }
    .social-meta { flex: 1; min-width: 0; }
    .social-name { font-weight: 600; font-size: 0.9rem; }
    .social-handle { font-size: 0.78rem; color: var(--muted); }
    .social-network {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--muted);
      text-transform: uppercase;
    }
    .social-body {
      font-size: 0.92rem;
      color: #374151;
      margin-bottom: 12px;
      white-space: pre-wrap;
    }
    .social-media img {
      width: 100%;
      max-height: 220px;
      object-fit: cover;
      border-radius: 10px;
      margin-bottom: 10px;
    }
    .social-hashtags { display: flex; flex-wrap: wrap; gap: 6px; }
    .social-hashtags span {
      background: #eff6ff;
      color: #1e40af;
      font-size: 0.8rem;
      padding: 3px 8px;
      border-radius: 6px;
    }
    .actions {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      margin-top: 8px;
      align-items: center;
    }
    button, .button {
      padding: 12px 20px;
      border-radius: 10px;
      border: none;
      font-weight: 600;
      cursor: pointer;
      font-size: 0.95rem;
      text-decoration: none;
    }
    button.primary { background: var(--success); color: #fff; }
    button.secondary { background: #f3f4f6; color: #374151; }
    button.danger { background: var(--danger); color: #fff; }
    button:hover { opacity: 0.92; }
    textarea {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      font-family: inherit;
      font-size: 0.95rem;
      resize: vertical;
      min-height: 100px;
    }
    .feedback-list {
      list-style: none;
      margin: 0;
      padding: 0;
      max-height: 280px;
      overflow: auto;
    }
    .feedback-item {
      border-bottom: 1px solid var(--border);
      padding: 12px 0;
    }
    .feedback-item:last-child { border-bottom: none; }
    .feedback-meta {
      font-size: 0.78rem;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .feedback-comment {
      color: #374151;
      white-space: pre-wrap;
    }
    .footer {
      text-align: center;
      color: var(--muted);
      font-size: 0.85rem;
      margin-top: 32px;
      padding: 0 20px 32px;
    }
    @media (max-width: 640px) {
      .draft-title { font-size: 1.35rem; }
      .preview-header-inner { flex-direction: column; align-items: flex-start; }
    }
  </style>
</head>
<body>
  <header class="preview-header">
    <div class="preview-header-inner">
      <div class="brand-name">${escapeHtml(brand.company_name)}</div>
      <div style="font-size:0.85rem;opacity:0.85">Revisión de contenido</div>
    </div>
  </header>
  <main class="container">
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <section class="card">
      ${draft.hero_image ? `<img src="${escapeHtml(draft.hero_image)}" alt="${escapeHtml(draft.hero_alt || 'Imagen')}" class="hero-image">` : ''}
      <h1 class="draft-title">${escapeHtml(draft.title)}</h1>
      <div class="draft-content">${renderDraftBody(draft)}</div>
    </section>

    <section class="card">
      <h2>Metadata</h2>
      <div class="meta-grid">
        <div class="meta-item"><strong>Palabras</strong>${words}</div>
        <div class="meta-item"><strong>Keywords</strong>${keywords.length ? escapeHtml(keywords.join(', ')) : '<span style="color:var(--muted)">—</span>'}</div>
        <div class="meta-item"><strong>Estado</strong><span class="badge ${statusClass[draft.status] || 'warning'}">${statusLabel[draft.status] || escapeHtml(draft.status)}</span></div>
        <div class="meta-item"><strong>Revisado por</strong>${draft.approved_by ? escapeHtml(draft.approved_by) : '<span style="color:var(--muted)">—</span>'}</div>
        <div class="meta-item"><strong>Fecha programada</strong>${scheduledHtml}</div>
        <div class="meta-item"><strong>Redes seleccionadas</strong><div class="network-tags" style="margin-bottom:0;margin-top:4px;">${networkTags || '<span style="color:var(--muted)">—</span>'}</div></div>
      </div>
    </section>

    <section class="card">
      <h2>Vista previa en redes</h2>
      <div class="social-grid">
        ${networks.map(n => socialCard(n)).join('')}
      </div>
    </section>

    <section class="card">
      <h2>Acciones del cliente</h2>
      <p style="color:var(--muted);margin-top:-8px;margin-bottom:18px;">Si el contenido te parece correcto, aprobá el borrador. Si necesitás ajustes, envianos tu feedback.</p>
      <div class="actions">
        <form method="POST" action="/admin/review/${draft.id}/client-preview?token=${encodeURIComponent(token)}" data-confirm="¿Aprobar este borrador?" data-confirm-danger="false">
          <input type="hidden" name="action" value="approve">
          <button type="submit" class="primary">Aprobar contenido</button>
        </form>
      </div>
      <form method="POST" action="/admin/review/${draft.id}/client-preview?token=${encodeURIComponent(token)}" style="margin-top:20px;">
        <input type="hidden" name="action" value="feedback">
        <label for="client-comment" style="display:block;font-weight:600;margin-bottom:8px;">Solicitar cambios</label>
        <textarea id="client-comment" name="comment" placeholder="¿Qué ajustes necesitás? Ej: más corto, otro tono, corregir datos..." required></textarea>
        <div class="actions">
          <button type="submit" class="secondary">Enviar solicitud de cambios</button>
        </div>
      </form>
    </section>

    <section class="card">
      <h2>Historial de revisiones del cliente</h2>
      ${feedbackListHtml}
    </section>
  </main>
  <footer class="footer">
    ${escapeHtml(brand.company_data)}
    ${poweredBy}
  </footer>
</body>
</html>`;
}
