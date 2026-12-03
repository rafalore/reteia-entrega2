/**
 * search-verification.ts - Google Search Console / Bing verification skeleton
 *
 * Stores domain ownership verification records and provides helpers to build
 * DNS TXT records and HTML verification files. Real DNS lookups and provider
 * API submissions are intentionally left as skeletons because they require
 * live credentials and external DNS propagation.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { randomBytes } from 'crypto';
import { db } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { layout, escapeHtml } from './views';
import { logger } from './logger';

/**
 * Supported search-engine providers.
 */
export type SearchProvider = 'google' | 'bing';

/**
 * Verification method chosen by the user.
 */
export type VerificationMethod = 'dns' | 'html';

/**
 * Lifecycle status of a verification attempt.
 */
export type VerificationStatus = 'pending' | 'verified' | 'failed';

/**
 * SearchVerification row stored in `search_verifications`.
 */
export interface SearchVerification {
  id: number;
  domain: string;
  provider: SearchProvider;
  method: VerificationMethod;
  token: string;
  token_encrypted: string;
  status: VerificationStatus;
  html_filename: string | null;
  notes: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Input used to create a new verification record.
 */
export interface CreateSearchVerificationInput {
  domain: string;
  provider: SearchProvider;
  method: VerificationMethod;
  token?: string;
  htmlFilename?: string;
  notes?: string;
}

/**
 * Input used to update an existing verification record.
 */
export interface UpdateSearchVerificationInput {
  domain?: string;
  provider?: SearchProvider;
  method?: VerificationMethod;
  token?: string;
  htmlFilename?: string;
  notes?: string;
  status?: VerificationStatus;
  verifiedAt?: string;
}

/**
 * Generate a random verification token suitable for DNS TXT or HTML meta tags.
 */
export function generateVerificationToken(): string {
  return `reteia-verify-${randomBytes(24).toString('hex')}`;
}

/**
 * Build the exact DNS TXT record value to publish.
 */
export function buildDnsTxtRecord(token: string): string {
  return token;
}

/**
 * Build the contents of an HTML verification file.
 */
export function buildHtmlFileContent(token: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="google-site-verification" content="${escapeHtml(token)}" />
  <meta name="msvalidate.01" content="${escapeHtml(token)}" />
  <title>Verificación de propiedad</title>
</head>
<body>
  Verificación de propiedad del dominio para Reteia.
</body>
</html>`;
}

/**
 * Build the recommended HTML filename for a provider.
 */
export function buildHtmlFilename(provider: SearchProvider): string {
  return provider === 'bing' ? 'BingSiteAuth.xml' : 'google';
}

/**
 * Validate a domain string and return a normalized version.
 */
export function normalizeDomain(domain: string): string {
  let d = domain.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '');
  d = d.replace(/\/.*$/, '');
  return d;
}

/**
 * Create a new search verification record.
 */
export function createSearchVerification(input: CreateSearchVerificationInput): SearchVerification {
  const domain = normalizeDomain(input.domain);
  if (!domain) throw new Error('El dominio es obligatorio.');
  const provider = input.provider || 'google';
  const method = input.method || 'dns';
  const token = input.token?.trim() || generateVerificationToken();
  const encrypted = encryptSecret(token) ?? token;
  const htmlFilename = method === 'html'
    ? (input.htmlFilename?.trim() || buildHtmlFilename(provider))
    : null;
  const notes = input.notes?.trim() || null;

  const result = db.prepare(`
    INSERT INTO search_verifications (domain, provider, method, token_encrypted, status, html_filename, notes)
    VALUES (?, ?, ?, ?, 'pending', ?, ?)
  `).run(domain, provider, method, encrypted, htmlFilename, notes);

  return getSearchVerificationById(Number(result.lastInsertRowid))!;
}

/**
 * Retrieve a single verification record by id.
 */
export function getSearchVerificationById(id: number): SearchVerification | undefined {
  const row = db.prepare('SELECT * FROM search_verifications WHERE id = ?').get(id) as SearchVerification | undefined;
  if (!row) return undefined;
  row.token = decryptSecret(row.token_encrypted) || row.token_encrypted;
  return row;
}

/**
 * List all verification records ordered by most recently updated.
 */
export function getSearchVerifications(provider?: SearchProvider): SearchVerification[] {
  const sql = provider
    ? 'SELECT * FROM search_verifications WHERE provider = ? ORDER BY updated_at DESC'
    : 'SELECT * FROM search_verifications ORDER BY updated_at DESC';
  const rows = (provider
    ? db.prepare(sql).all(provider)
    : db.prepare(sql).all()) as SearchVerification[];
  for (const row of rows) {
    row.token = decryptSecret(row.token_encrypted) || row.token_encrypted;
  }
  return rows;
}

/**
 * Update a verification record.
 */
export function updateSearchVerification(id: number, input: UpdateSearchVerificationInput): SearchVerification | undefined {
  const existing = getSearchVerificationById(id);
  if (!existing) return undefined;

  const sets: string[] = [];
  const values: any[] = [];

  if (input.domain !== undefined) {
    const domain = normalizeDomain(input.domain);
    if (!domain) throw new Error('El dominio es obligatorio.');
    sets.push('domain = ?');
    values.push(domain);
  }
  if (input.provider !== undefined) {
    sets.push('provider = ?');
    values.push(input.provider);
  }
  if (input.method !== undefined) {
    sets.push('method = ?');
    values.push(input.method);
    if (input.method === 'html' && input.htmlFilename === undefined) {
      sets.push('html_filename = ?');
      values.push(buildHtmlFilename(input.provider || existing.provider));
    }
  }
  if (input.token !== undefined) {
    sets.push('token_encrypted = ?');
    values.push(encryptSecret(input.token) ?? input.token);
  }
  if (input.htmlFilename !== undefined) {
    sets.push('html_filename = ?');
    values.push(input.htmlFilename || null);
  }
  if (input.notes !== undefined) {
    sets.push('notes = ?');
    values.push(input.notes?.trim() || null);
  }
  if (input.status !== undefined) {
    sets.push('status = ?');
    values.push(input.status);
    if (input.status === 'verified') {
      sets.push('verified_at = ?');
      values.push(input.verifiedAt || new Date().toISOString());
    }
  }
  if (input.verifiedAt !== undefined) {
    sets.push('verified_at = ?');
    values.push(input.verifiedAt || null);
  }
  if (sets.length === 0) return existing;

  values.push(id);
  db.prepare(`UPDATE search_verifications SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...values);
  return getSearchVerificationById(id);
}

/**
 * Delete a verification record.
 */
export function deleteSearchVerification(id: number): boolean {
  const result = db.prepare('DELETE FROM search_verifications WHERE id = ?').run(id);
  return result.changes > 0;
}

/**
 * Skeleton DNS verification helper.
 *
 * Does NOT perform a live DNS query. Returns the expected TXT value and
 * instructions for manual validation. A future implementation can call
 * `dns.resolveTxt()` from Node or an external service.
 */
export function verifyDnsRecord(domain: string, token: string): {
  ok: boolean;
  expected: string;
  instructions: string;
} {
  logger.info(`[search-verification] Skeleton DNS check requested for ${domain}`);
  return {
    ok: false,
    expected: buildDnsTxtRecord(token),
    instructions: `Publicá un registro TXT en ${domain} con el valor mostrado y esperá la propagación DNS. Luego volvé a ejecutar la verificación o usá la consola de Google/Bing para confirmar.`,
  };
}

/**
 * Skeleton HTML file verification helper.
 *
 * Does NOT fetch the live file. Returns the expected path and content. Real
 * verification should be done via the provider console or an HTTP request
 * after the user uploads the file.
 */
export function verifyHtmlFile(domain: string, filename: string, token: string): {
  ok: boolean;
  expectedUrl: string;
  content: string;
  instructions: string;
} {
  logger.info(`[search-verification] Skeleton HTML check requested for ${domain}/${filename}`);
  return {
    ok: false,
    expectedUrl: `https://${domain}/${filename}`,
    content: buildHtmlFileContent(token),
    instructions: `Subí el archivo a la raíz del sitio https://${domain}/ y abrí la URL esperada en una pestaña privada. Luego confirmá la verificación desde la consola del buscador.`,
  };
}

/**
 * Render the admin management page for search verifications.
 */
export function renderSearchVerificationPage(
  user: { username: string; role: string },
  records: SearchVerification[],
  message?: string,
  isError?: boolean
): string {
  const rows = records.map(r => {
    const statusColor = r.status === 'verified' ? 'var(--success)' : r.status === 'failed' ? 'var(--danger)' : 'var(--warning)';
    const methodLabel = r.method === 'dns' ? 'DNS TXT' : 'HTML';
    const action = r.method === 'dns'
      ? `<form method="POST" action="/admin/search-verification/${r.id}/verify-dns" style="display:inline"><button type="submit" class="secondary small">Verificar DNS</button></form>`
      : `<form method="POST" action="/admin/search-verification/${r.id}/verify-html" style="display:inline"><button type="submit" class="secondary small">Verificar HTML</button></form>`;
    return `
      <tr>
        <td>${escapeHtml(r.domain)}</td>
        <td>${escapeHtml(r.provider)}</td>
        <td>${methodLabel}</td>
        <td><span style="color:${statusColor};font-weight:600">${escapeHtml(r.status)}</span></td>
        <td><code>${escapeHtml(r.token)}</code></td>
        <td>${r.verified_at ? escapeHtml(r.verified_at) : '-'}</td>
        <td class="actions">
          <a href="/admin/search-verification/${r.id}" class="button small">Ver</a>
          ${action}
          <form method="POST" action="/admin/search-verification/${r.id}/delete" style="display:inline" data-confirm="¿Eliminar esta verificación?">
            <button type="submit" class="danger small">Eliminar</button>
          </form>
        </td>
      </tr>
    `;
  }).join('');

  const alert = message
    ? `<div class="alert ${isError ? 'alert-error' : 'alert-success'}">${escapeHtml(message)}</div>`
    : '';

  const content = `
    <section class="hero"><h1>Verificación de dominios</h1><p>Google Search Console y Bing Webmaster Tools.</p></section>
    ${alert}
    <div class="card">
      <div class="actions" style="margin-bottom:16px">
        <a href="/admin/wizard/search-verification" class="button">Asistente de verificación</a>
        <a href="/admin/help/search-verification" target="_blank" class="button secondary">Guía</a>
      </div>
      <table class="data-table">
        <thead>
          <tr><th>Dominio</th><th>Proveedor</th><th>Método</th><th>Estado</th><th>Token</th><th>Verificado</th><th>Acciones</th></tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">No hay verificaciones registradas.</td></tr>'}
        </tbody>
      </table>
    </div>
    <style>
      .small { font-size: 0.85rem; padding: 6px 10px; }
      .actions { display: flex; gap: 8px; flex-wrap: wrap; }
      .actions form { margin: 0; }
    </style>
  `;
  return layout('Verificación de dominios', content, user);
}

/**
 * Render the detail page for a single verification record.
 */
export function renderSearchVerificationDetailPage(
  user: { username: string; role: string },
  record: SearchVerification,
  helperResult?: { ok: boolean; message: string }
): string {
  const instructions = record.method === 'dns'
    ? `<p>Publicá este registro TXT en la zona DNS de <strong>${escapeHtml(record.domain)}</strong>:</p>
       ${buildHtmlFileContent(record.token).replace(/<[^>]+>/g, '')}
       <pre class="code-block"><code>${escapeHtml(buildDnsTxtRecord(record.token))}</code></pre>`
    : `<p>Subí este contenido como <strong>${escapeHtml(record.html_filename || buildHtmlFilename(record.provider))}</strong> a la raíz del sitio:</p>
       <pre class="code-block"><code>${escapeHtml(buildHtmlFileContent(record.token))}</code></pre>`;

  const helper = helperResult
    ? `<div class="alert ${helperResult.ok ? 'alert-success' : 'alert-info'}">${escapeHtml(helperResult.message)}</div>`
    : '';

  const content = `
    <section class="hero"><h1>Verificación · ${escapeHtml(record.domain)}</h1><p>${escapeHtml(record.provider)} · ${record.method === 'dns' ? 'DNS TXT' : 'HTML'}</p></section>
    <div class="card">
      <p><strong>Estado:</strong> <span style="text-transform:capitalize">${escapeHtml(record.status)}</span></p>
      <p><strong>Token:</strong> <code>${escapeHtml(record.token)}</code></p>
      ${helper}
      <h3>Instrucciones</h3>
      ${instructions}
      <p style="color:var(--muted);font-size:.92rem;margin-top:14px">
        Este token tiene que ser <strong>exactamente el mismo</strong> que figura en la consola del buscador
        (${record.provider === 'bing'
          ? '<a href="https://www.bing.com/webmasters" target="_blank" rel="noopener noreferrer">Bing Webmaster Tools</a> → Configuración del sitio → Verificación de la propiedad'
          : '<a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer">Google Search Console</a> → Configuración → Verificación de la propiedad'}).
        Si difiere, eliminá este registro y recrealo con el token correcto. El clic en «Verificar» se hace siempre en la consola del buscador, no acá.
      </p>
      <div class="actions" style="margin-top:20px">
        <a href="/admin/search-verification" class="button secondary">Volver</a>
        <form method="POST" action="/admin/search-verification/${record.id}/mark-verified" style="display:inline">
          <button type="submit" class="button">Marcar como verificado</button>
        </form>
      </div>
    </div>
  `;
  return layout(`Verificación · ${record.domain}`, content, user);
}
