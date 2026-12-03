/**
 * agent-reach-views.ts - Agent-Reach research UI for the Reteia panel.
 *
 * Renders the Agent-Reach research page used by research-routes.ts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { escapeHtml } from './accessibility';

/**
 * agentReachPage - Render the Agent-Reach research page.
 * @param user - Current authenticated user.
 * @param status - Installation status.
 * @returns HTML string for the page.
 */
export function agentReachPage(
  user: any,
  status?: { installed: boolean; version?: string; error?: string },
): string {
  const statusHtml = status
    ? `<div class="mb-4 p-3 rounded ${status.installed ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}">
         ${status.installed ? `✅ Agent-Reach instalado (${escapeHtml(status.version ?? '')})` : `⚠️ ${escapeHtml(status.error || 'Agent-Reach no instalado')}`}
       </div>`
    : '';

  return `
    <div class="max-w-4xl mx-auto p-6">
      <h1 class="text-2xl font-bold mb-2">🔍 Alcance en IA</h1>
      <p class="text-gray-600 mb-6">Backend opcional de investigación: leé webs, YouTube, RSS, GitHub y buscá en la web. Requiere instalación. Ver <a href="/admin/docs/guides/AGENT_REACH_SETUP.md" class="text-blue-600 underline">guía de configuración</a>.</p>
      ${statusHtml}
      <div class="bg-white p-6 rounded shadow space-y-4">
        <div>
          <label class="block text-sm font-medium mb-1">Canal</label>
          <select id="ar-channel" class="w-full border rounded p-2">
            <option value="web">Web (Jina Reader)</option>
            <option value="youtube">YouTube (subtítulos)</option>
            <option value="rss">RSS/Atom feed</option>
            <option value="github">GitHub (owner/repo)</option>
            <option value="search">Búsqueda semántica web</option>
          </select>
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">URL / Query / Repo</label>
          <input id="ar-input" class="w-full border rounded p-2" placeholder="https://... o query o owner/repo" />
        </div>
        <button id="ar-run" class="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">Ejecutar</button>
        <pre id="ar-output" class="hidden p-4 bg-gray-900 text-green-400 rounded text-sm overflow-auto max-h-96"></pre>
      </div>
      <script>
        document.getElementById('ar-run').addEventListener('click', async () => {
          const channel = document.getElementById('ar-channel').value;
          const input = document.getElementById('ar-input').value.trim();
          const out = document.getElementById('ar-output');
          if (!input) return alert('Ingresá un valor');
          out.classList.remove('hidden');
          out.textContent = 'Cargando...';
          const body = channel === 'github' ? { repo: input } : channel === 'search' ? { query: input } : { url: input };
          try {
            const res = await fetch('/admin/api/research/agent-reach/' + channel, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) });
            const data = await res.json();
            out.textContent = data.success ? data.output : 'Error: ' + (data.error || 'Desconocido');
          } catch (e) {
            out.textContent = 'Error de red: ' + e.message;
          }
        });
      </script>
    </div>
  `;
}
