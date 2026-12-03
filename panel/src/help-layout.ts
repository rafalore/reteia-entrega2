/**
 * help-layout.ts - Standalone full-width layout for help and tutorial pages.
 *
 * Help content (video tutorials, guides, docs) renders better with the whole
 * browser width for reading, so these pages opt out of the panel shell: no
 * sidebar, no topbar, just a slim header with a back link. The panel links to
 * these pages with target="_blank" (see helpPanelLink below), so the user
 * keeps the panel open in the original tab.
 *
 * URLs do NOT change: the same /admin/tutorials/* and /admin/help/* routes
 * render with this layout instead of the panel `layout()`.
 *
 * All UI text is in Spanish; only documentation comments are in English.
 */

/**
 * HelpStandaloneOptions - Tuning knobs for the standalone help shell.
 */
export interface HelpStandaloneOptions {
  /** CSP nonce for the inline theme bootstrap script and styles. */
  nonce?: string;
  /** True for wide surfaces (video player, card grids); false (default) for
   *  long-form reading, where the column stays narrow for readability. */
  wide?: boolean;
  /** Where the back link points. Defaults to '/admin/help'. */
  backHref?: string;
  /** Back link label. Defaults to 'Volver a ayuda'. */
  backLabel?: string;
}

/**
 * helpStandaloneLayout - Render a complete HTML document without the panel
 * sidebar/topbar, using the same design tokens and theme bootstrap as the
 * panel so the page still matches the user's light/dark preference.
 */
export function helpStandaloneLayout(
  title: string,
  content: string,
  opts: HelpStandaloneOptions = {}
): string {
  const {
    nonce,
    wide = false,
    backHref = '/admin/help',
    backLabel = 'Volver a ayuda',
  } = opts;
  const nonceAttr = nonce ? ` nonce="${escapeAttr(nonce)}"` : '';
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex">
  <title>${escapeHtml(title)} · Ayuda</title>
  <link rel="stylesheet" href="/css/design-tokens.css">
  <link rel="stylesheet" href="/css/accessibility.css">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Montserrat:wght@600;700;800&display=swap" rel="stylesheet">
  <script${nonceAttr}>
    (function() {
      const stored = localStorage.getItem('panel-theme');
      const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const theme = stored === 'light' ? 'light' : (stored === 'dark' ? 'dark' : (systemDark ? 'dark' : 'light'));
      document.documentElement.setAttribute('data-theme', theme);
    })();
  </script>
  <style${nonceAttr}>
    /* Scoped to .help-standalone: this shell coexists with page-level styles
       without touching panel classes. Color tokens live in design-tokens.css. */
    .help-standalone {
      margin: 0;
      font-family: var(--font-body);
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      line-height: 1.55;
    }
    .help-standalone *, .help-standalone *::before, .help-standalone *::after { box-sizing: border-box; }
    .help-standalone h1, .help-standalone h2, .help-standalone h3, .help-standalone h4, .help-standalone h5, .help-standalone h6 { font-family: var(--font-heading); margin-top: 0; }
    .help-standalone :focus-visible { outline: 2px solid var(--focus-ring, var(--cyan)); outline-offset: 2px; }
    .help-standalone a { color: var(--cyan); text-decoration: none; }
    .help-standalone a:hover { text-decoration: underline; }
    @media (prefers-reduced-motion: reduce) {
      .help-standalone *, .help-standalone *::before, .help-standalone *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
    }

    .help-topbar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 20px;
      background: var(--card);
      border-bottom: 1px solid var(--border);
    }
    .help-topbar-back { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 0.9rem; font-weight: 500; }
    .help-topbar-back:hover { color: var(--cyan); }
    .help-topbar-home { font-size: 0.9rem; font-weight: 600; color: var(--text); }

    .help-main {
      max-width: 880px;
      margin: 0 auto;
      padding: 28px 20px 48px;
    }
    .help-main.help-main-wide { max-width: 1200px; }

    .help-standalone .hero { padding: 20px 0 24px; }
    .help-standalone .hero h1 { font-size: 2rem; margin-bottom: 8px; }
    .help-standalone .hero p { color: var(--muted); max-width: 720px; margin: 0 0 8px; }

    .help-standalone .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius-card);
      box-shadow: var(--shadow-card);
      padding: 24px;
      margin-bottom: 24px;
    }

    .help-standalone .alert { padding: 14px 16px; border-radius: 10px; margin-bottom: 20px; border: 1px solid; }
    .help-standalone .alert.error { background: var(--danger-bg); color: var(--danger-text); border-color: var(--danger); }
    .help-standalone .alert.success { background: var(--success-bg); color: var(--success-text); border-color: var(--success); }

    .help-standalone .badge { display: inline-block; padding: 4px 10px; border-radius: var(--radius-chip); font-size: 0.75rem; font-weight: 600; }
    .help-standalone .badge.default { background: var(--cyan-soft); color: var(--cyan); border: 1px solid var(--border); }
    .help-standalone .badge.approved { background: var(--success-bg); color: var(--success); border: 1px solid var(--success); }

    .help-standalone label { display: block; margin-bottom: 6px; font-weight: 500; font-size: 0.92rem; color: var(--text); }
    .help-standalone input[type="text"], .help-standalone input[type="url"], .help-standalone input[type="number"], .help-standalone textarea, .help-standalone select {
      width: 100%;
      padding: 11px 14px;
      margin-bottom: 16px;
      border: 1px solid var(--border);
      border-radius: var(--radius-btn);
      background: var(--bg2);
      color: var(--text);
      font-size: 0.95rem;
      font-family: inherit;
      outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .help-standalone input:focus, .help-standalone textarea:focus, .help-standalone select:focus {
      border-color: var(--cyan);
      box-shadow: 0 0 0 3px var(--cyan-soft);
    }
    .help-standalone input[type="checkbox"] { width: auto; margin: 0 8px 0 0; accent-color: var(--cyan); }

    .help-standalone .actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .help-standalone button {
      background: var(--brand-primary);
      color: var(--on-accent);
      border: none;
      padding: 11px 22px;
      border-radius: var(--radius-btn);
      cursor: pointer;
      font-size: 0.95rem;
      font-weight: 600;
      transition: transform 0.1s, filter 0.2s;
    }
    .help-standalone button:hover { filter: brightness(1.15); }
    .help-standalone button:active { transform: translateY(1px); }
    .help-standalone button.secondary { background: var(--cyan-soft); border: 1px solid var(--border); color: var(--cyan); }

    .help-standalone .back-link { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 16px; color: var(--muted); font-size: 0.9rem; }

    @media (max-width: 640px) {
      .help-main { padding: 18px 14px 36px; }
      .help-standalone .hero h1 { font-size: 1.5rem; }
      .help-standalone .card { padding: 16px; }
    }
  </style>
</head>
<body class="help-standalone">
  <header class="help-topbar">
    <a class="help-topbar-back" href="${escapeAttr(backHref)}">← ${escapeHtml(backLabel)}</a>
    <a class="help-topbar-home" href="/admin/help">Centro de ayuda</a>
  </header>
  <main id="main-content" class="help-main${wide ? ' help-main-wide' : ''}">
    ${content}
  </main>
</body>
</html>`;
}

/**
 * helpPanelLink - Render a link to a help/tutorial page that opens in a new
 * browser tab, keeping the panel open underneath. Use this everywhere the
 * panel surfaces a link to /admin/help/* or /admin/tutorials/*.
 */
export function helpPanelLink(href: string, label: string, className?: string): string {
  const cls = className ? ` class="${escapeAttr(className)}"` : '';
  return `<a href="${escapeAttr(href)}"${cls} target="_blank" rel="noopener">${escapeHtml(label)}</a>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s);
}
