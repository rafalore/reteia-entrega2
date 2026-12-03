/**
 * geo-views.ts - GEO optimizer UI views for the Reteia panel.
 *
 * Renders the GEO optimizer page and result cards used by geo-routes.ts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/**
 * geoOptimizerPage - Render the GEO optimizer page.
 * @param user - Current authenticated user.
 * @param result - Optional optimization result to display.
 * @param status - E-GEO installation status.
 * @returns HTML string for the page.
 */
export function geoOptimizerPage(
  user: any,
  result?: { success: boolean; score?: number; rankBefore?: number; rankAfter?: number; rankImprovement?: number; optimizedText?: string; schemaJson?: string; reportMarkdown?: string; error?: string },
  status?: { installed: boolean; version?: string; error?: string },
): string {
  const statusHtml = status
    ? `<div class="mb-4 p-3 rounded ${status.installed ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}">
         ${status.installed ? `✅ E-GEO instalado (${escapeHtml(status.version ?? '')})` : `⚠️ ${escapeHtml(status.error || 'E-GEO no instalado')}`}
       </div>`
    : '';

  const resultHtml = result
    ? `<div class="mt-6 space-y-4">
         ${result.success
           ? `<div class="grid grid-cols-3 gap-4">
                <div class="p-4 bg-white rounded shadow"><div class="text-sm text-gray-500">Score GEO</div><div class="text-2xl font-bold">${result.score ?? '-'}/100</div></div>
                <div class="p-4 bg-white rounded shadow"><div class="text-sm text-gray-500">Rank antes</div><div class="text-2xl font-bold">#${result.rankBefore ?? '-'}</div></div>
                <div class="p-4 bg-white rounded shadow"><div class="text-sm text-gray-500">Rank después</div><div class="text-2xl font-bold">#${result.rankAfter ?? '-'}</div></div>
              </div>
              ${result.optimizedText ? `<details class="bg-white rounded shadow"><summary class="p-4 cursor-pointer font-semibold">Texto optimizado</summary><div class="p-4 whitespace-pre-wrap border-t">${escapeHtml(result.optimizedText)}</div></details>` : ''}
              ${result.schemaJson ? `<details class="bg-white rounded shadow"><summary class="p-4 cursor-pointer font-semibold">Schema JSON-LD</summary><pre class="p-4 text-sm overflow-auto border-t">${escapeHtml(result.schemaJson)}</pre></details>` : ''}
              ${result.reportMarkdown ? `<details class="bg-white rounded shadow"><summary class="p-4 cursor-pointer font-semibold">Reporte completo</summary><div class="p-4 whitespace-pre-wrap border-t">${escapeHtml(result.reportMarkdown)}</div></details>` : ''}`
           : `<div class="p-4 bg-red-100 text-red-800 rounded">Error: ${escapeHtml(result.error || 'Desconocido')}</div>`}
       </div>`
    : '';

  return `
    <div class="max-w-5xl mx-auto p-6">
      <h1 class="text-2xl font-bold mb-2">🎯 Posicionamiento en IA</h1>
      <p class="text-gray-600 mb-6">Optimizá contenido para que sea citado por ChatGPT, Perplexity, Gemini y Claude. Basado en <a href="https://github.com/mverab/eGEOagents" target="_blank" class="text-blue-600 underline">E-GEO</a>.</p>
      ${statusHtml}
      <form method="post" action="/admin/geo/optimize" class="bg-white p-6 rounded shadow space-y-4">
        <div>
          <label class="block text-sm font-medium mb-1">Contenido a optimizar</label>
          <textarea name="content" rows="10" class="w-full border rounded p-3 font-mono text-sm" placeholder="Pegá aquí el texto o markdown del post / artículo..."></textarea>
        </div>
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium mb-1">Query de referencia (opcional)</label>
            <input name="query" class="w-full border rounded p-2" placeholder="Ej: best social media management tool" />
          </div>
          <div>
            <label class="block text-sm font-medium mb-1">Tipo de schema</label>
            <select name="schemaType" class="w-full border rounded p-2">
              <option value="Article">Article</option>
              <option value="Product">Product</option>
              <option value="Service">Service</option>
              <option value="Organization">Organization</option>
              <option value="FAQPage">FAQPage</option>
            </select>
          </div>
        </div>
        <div class="flex items-center gap-4">
          <button type="submit" class="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">Optimizar con GEO</button>
          <label class="flex items-center gap-2 text-sm">
            <input type="checkbox" name="mock" value="1" /> Modo mock (sin API key)
          </label>
        </div>
      </form>
      ${resultHtml}
    </div>
  `;
}

/**
 * escapeHtml - Escape HTML special characters to prevent XSS.
 * @param text - Raw text to escape.
 * @returns Escaped HTML string.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
