/**
 * @file admin-html.ts
 * @brief Tiny HTML helpers for the server-rendered admin UI (F2 /admin/ai).
 *
 * @description
 * No framework and no build step: every admin page is a plain string built
 * here. `esc()` MUST wrap every user/env-controlled string that lands in
 * HTML (env values, provider names from the catalog, flash messages, form
 * fields). `pageLayout()` carries the house visual style of the public `GET /`
 * page (deep navy background, light text, cyan accents).
 *
 * Related files:
 *   - `admin-auth.ts`: login page.
 *   - `admin-ui.ts`: every tab + the wizard.
 */

/** Escape a string for HTML text/attribute context. */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Mask a secret for display: only the last 4 chars are ever visible. */
export function maskSecret(value: string): string {
  if (!value) return '';
  const tail = value.slice(-4);
  return `••••••••${tail}`;
}

/**
 * pageLayout - Full HTML document with the house style.
 * @param title - Page <title> and <h1> label.
 * @param body - Pre-escaped HTML for the <main> block.
 */
export function pageLayout(title: string, body: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)} · Comway AI</title>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="robots" content="noindex,nofollow">` +
    `<style>
body{font-family:system-ui,sans-serif;background:#00081A;color:#E6F0FF;margin:0;min-height:100vh}
main{max-width:60rem;margin:0 auto;padding:2rem 1rem 4rem}
a{color:#00FFFF}
h1{font-size:1.4rem}h2{font-size:1.05rem;margin:1.6rem 0 .6rem}
.card{background:#0A1430;border:1px solid #1E3A6E;border-radius:10px;padding:1rem 1.1rem;margin:.9rem 0}
.card h3{margin:.1rem 0 .5rem;font-size:1rem}
label{display:block;font-size:.85rem;color:#9FB8E8;margin:.55rem 0 .15rem}
input[type=text],input[type=password],input[type=number],textarea,select{width:100%;box-sizing:border-box;background:#061026;color:#E6F0FF;border:1px solid #1E3A6E;border-radius:6px;padding:.45rem .55rem;font:inherit}
textarea{font-family:ui-monospace,monospace;font-size:.85rem;min-height:16rem}
input[type=checkbox]{width:auto;margin-right:.35rem}
button,.btn{background:#00A8B5;color:#001018;border:0;border-radius:6px;padding:.5rem .9rem;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block}
button.danger{background:#C0392B;color:#fff}
button.secondary{background:#1E3A6E;color:#E6F0FF}
table{width:100%;border-collapse:collapse;font-size:.85rem}
th,td{text-align:left;padding:.35rem .5rem;border-bottom:1px solid #1E3A6E;vertical-align:top}
.badge{display:inline-block;border-radius:999px;padding:.1rem .55rem;font-size:.75rem;font-weight:700;background:#1E3A6E;color:#E6F0FF}
.badge.ok{background:#145A32;color:#A9F5C3}.badge.off{background:#5A4A14;color:#F5E3A9}.badge.err{background:#5A1A1A;color:#F5A9A9}
.flash{border-radius:8px;padding:.7rem .9rem;margin:.8rem 0;font-size:.9rem}
.flash.ok{background:#0E3B25;border:1px solid #1E7A4A}.flash.error{background:#3B0E0E;border:1px solid #7A1E1E}
.flash.info{background:#0E2B3B;border:1px solid #1E4A6E}
.muted{color:#8AA3D0;font-size:.82rem}
nav.tabs{display:flex;gap:.4rem;flex-wrap:wrap;margin:1rem 0}
nav.tabs a{border:1px solid #1E3A6E;border-radius:6px;padding:.4rem .7rem;text-decoration:none;color:#9FB8E8}
nav.tabs a.active{background:#00A8B5;color:#001018;border-color:#00A8B5;font-weight:700}
.row{display:flex;gap:1rem;flex-wrap:wrap}.row>div{flex:1;min-width:9rem}
.actions{margin-top:.8rem;display:flex;gap:.6rem;flex-wrap:wrap;align-items:center}
code,kbd{background:#061026;border:1px solid #1E3A6E;border-radius:4px;padding:.1rem .35rem;font-size:.85rem}
pre{background:#061026;border:1px solid #1E3A6E;border-radius:8px;padding:.8rem;overflow-x:auto;font-size:.82rem}
.inline{display:inline}
</style></head><body><main>${body}</main></body></html>`;
}
