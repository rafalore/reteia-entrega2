/**
 * modules-views.ts - Server-side HTML for the on/off module system (F2).
 *
 * Purpose:
 *   Render the admin page where users inspect and toggle panel modules
 *   (presets, search, per-module switches, always-on section, read-only
 *   mode) and the friendly 403 page shown by the feature gate. Resolution
 *   logic is synchronous on purpose: pages render without awaiting the
 *   license client, using the in-memory status cache instead.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { layout, escapeHtml } from './views';
import { licenseAllowsFeatureSync } from './license';
import { getFeatureOverride } from './db';
import {
  MODULE_GROUPS,
  CORE_MODULES,
  PRESETS,
  DEFAULT_OFF_FEATURES,
  type ModuleInfo,
} from './modules';

export interface ResolvedModule extends ModuleInfo {
  /** Final state after license x override resolution. */
  state: 'on' | 'off';
  /** Whether the license allows the feature (hard gate). */
  licenseAllowed: boolean;
  /** True when a local override row exists. */
  hasOverride: boolean;
  /** Human-readable resolution reason for the UI. */
  reason: string;
}

/**
 * @summary Synchronous module resolution for HTML rendering.
 * Mirrors the async resolver in modules-routes.ts but reads the license
 * from the in-memory cache; identical reason strings keep API and UI equal.
 * @param mod - Module definition.
 * @returns The module with its current resolved state.
 */
export function resolveModuleSync(mod: ModuleInfo): ResolvedModule {
  const licenseAllowed = licenseAllowsFeatureSync(mod.feature);
  const override = getFeatureOverride(mod.feature);
  const defaultOff = DEFAULT_OFF_FEATURES.has(mod.feature);
  // Default-OFF real (agentic_runtime y triggers agenticos): solo prenden con
  // override ON explicito; el borrado de override los deja apagados.
  const state: 'on' | 'off' = defaultOff
    ? licenseAllowed && override === true ? 'on' : 'off'
    : licenseAllowed && override !== false ? 'on' : 'off';
  let reason: string;
  if (!licenseAllowed) {
    reason = 'Tu plan no incluye este módulo. Pedilo para activarlo.';
  } else if (override === false) {
    reason = 'Lo apagaste vos. Podés volver a activarlo cuando quieras.';
  } else if (defaultOff) {
    reason = 'Viene apagado: activalo solo si querés usarlo.';
  } else if (mod.premium) {
    reason = 'Incluido en tu plan y activado.';
  } else {
    reason = 'Activado (viene por defecto).';
  }
  return { ...mod, state, licenseAllowed, hasOverride: override !== undefined, reason };
}

/** Switch styles: accessible checkbox + slider, never color-only. */
const MOD_STYLES = `
  <style>
    .mod-header p { color: var(--muted); margin: 4px 0 0; }
    .mod-toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; margin-bottom: 24px; }
    .mod-search { flex: 1 1 260px; max-width: 420px; }
    .mod-search input { width: 100%; padding: 10px 14px; border-radius: var(--radius-btn); border: 1px solid var(--border); background: var(--bg2); color: var(--text); font-size: 0.95rem; }
    .mod-search input:focus-visible { outline: 2px solid var(--cyan); outline-offset: 2px; }
    .mod-preset-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
    .mod-preset { display: flex; flex-direction: column; gap: 8px; }
    .mod-preset .forWho { color: var(--cyan); font-size: 0.8rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; margin: 0; }
    .mod-preset p { color: var(--muted); font-size: 0.88rem; margin: 0; flex: 1; }
    .mod-group { margin-bottom: 8px; }
    .mod-group > h3 { margin-bottom: 2px; }
    .mod-group > .mod-group-desc { color: var(--muted); font-size: 0.88rem; margin: 0 0 14px; }
    .mod-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; border-bottom: 1px solid var(--border); }
    .mod-row:last-child { border-bottom: none; }
    .mod-row-info { flex: 1; min-width: 0; }
    .mod-row-info strong { display: block; margin-bottom: 2px; }
    .mod-row-info .mod-desc { color: var(--muted); font-size: 0.88rem; margin: 0; }
    .mod-row-info .mod-reason { font-size: 0.8rem; margin: 4px 0 0; color: var(--text); }
    .mod-switch { position: relative; display: inline-flex; align-items: center; flex-shrink: 0; }
    .mod-switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
    .mod-slider { display: block; width: 44px; height: 24px; border-radius: 12px; background: var(--muted); position: relative; transition: background var(--transition-fast); }
    .mod-slider::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: var(--on-accent); transition: transform var(--transition-fast); }
    .mod-switch input:checked + .mod-slider { background: var(--success); }
    .mod-switch input:checked + .mod-slider::after { transform: translateX(20px); }
    .mod-switch input:focus-visible + .mod-slider { outline: 2px solid var(--cyan); outline-offset: 2px; }
    .mod-switch input:disabled { cursor: not-allowed; }
    .mod-switch input:disabled + .mod-slider { opacity: 0.5; }
    .mod-hidden { display: none; }
    .mod-core-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
    .mod-core-grid .card { margin-bottom: 0; }
    .mod-core-grid .card p { color: var(--muted); font-size: 0.88rem; margin: 0; }
    .mod-disabled-page { max-width: 520px; margin: 60px auto; text-align: center; }
    .mod-disabled-page p { color: var(--muted); }
    .mod-disabled-actions { display: flex; gap: 12px; justify-content: center; margin-top: 20px; flex-wrap: wrap; }
  </style>
`;

function badgeHtml(resolved: ResolvedModule): string {
  if (!resolved.licenseAllowed) {
    return '<span class="badge inactive">No incluido en tu plan</span>';
  }
  return resolved.state === 'on'
    ? '<span class="badge active">Activo</span>'
    : '<span class="badge inactive">Apagado</span>';
}

function moduleRowHtml(resolved: ResolvedModule, canManage: boolean): string {
  const disabled = !resolved.licenseAllowed || !canManage;
  return `
    <div class="mod-row" data-mod-row data-name="${escapeHtml(resolved.label.toLowerCase())}">
      <div class="mod-row-info">
        <strong>${escapeHtml(resolved.label)}</strong>
        <p class="mod-desc">${escapeHtml(resolved.description)}</p>
        <p class="mod-reason"><span data-mod-badge>${badgeHtml(resolved)}</span> <span data-mod-reason>${escapeHtml(resolved.reason)}</span></p>
      </div>
      <label class="mod-switch">
        <input
          type="checkbox"
          role="switch"
          data-mod-toggle="${escapeHtml(resolved.feature)}"
          ${resolved.state === 'on' ? 'checked' : ''}
          ${disabled ? 'disabled' : ''}
          aria-label="Activar o apagar ${escapeHtml(resolved.label)}"
        >
        <span class="mod-slider" aria-hidden="true"></span>
      </label>
    </div>
  `;
}

/**
 * @summary Render the modules admin page.
 * @param user - Authenticated user context for the layout.
 * @param canManage - True when the user holds modules.manage (enables writes).
 * @param nonce - `string` (optional) CSP nonce for the inline script.
 * @returns Full HTML page string.
 */
export function renderModulesPage(
  user: { username: string; role: string },
  canManage: boolean,
  nonce?: string,
): string {
  const groupsHtml = MODULE_GROUPS.map((group) => {
    const rows = group.modules
      .map((mod) => moduleRowHtml(resolveModuleSync(mod), canManage))
      .join('');
    return `
      <section class="card mod-group" data-mod-group>
        <h3>${escapeHtml(group.label)}</h3>
        <p class="mod-group-desc">${escapeHtml(group.description)}</p>
        ${rows}
      </section>
    `;
  }).join('');

  const presetsHtml = PRESETS.map((preset) => `
    <div class="card mod-preset">
      <h3>${escapeHtml(preset.label)}</h3>
      <p class="forWho">${escapeHtml(preset.forWho)}</p>
      <p>${escapeHtml(preset.description)}</p>
      ${canManage ? `<button type="button" data-mod-preset="${escapeHtml(preset.id)}" data-mod-preset-label="${escapeHtml(preset.label)}">Aplicar</button>` : ''}
    </div>
  `).join('');

  const coreHtml = CORE_MODULES.map((core) => `
    <div class="card">
      <h3>${escapeHtml(core.label)}</h3>
      <p>${escapeHtml(core.description)}</p>
    </div>
  `).join('');

  const content = `
    ${MOD_STYLES}
    <div class="mod-header">
      <h1>Módulos del panel</h1>
      <p>Tu plan te da acceso a todo, pero activá solo lo que uses. Arrancá con un preset y afiná después.</p>
    </div>
    ${canManage ? '' : `
      <div class="alert error" role="note">Estás en modo solo lectura: tu usuario no tiene permiso para cambiar módulos. Pedile a un administrador si necesitás algo distinto.</div>
    `}
    <div class="mod-toolbar">
      <div class="mod-search">
        <label for="mod-search-input">Buscar módulo</label>
        <input id="mod-search-input" type="search" placeholder="Ej: reportes, telegram, tests A/B…" autocomplete="off">
      </div>
      ${canManage ? '<button type="button" class="danger" data-mod-reset>Restaurar valores por defecto</button>' : ''}
    </div>
    <section class="card" data-mod-group>
      <h2>Presets</h2>
      <div class="mod-preset-grid">${presetsHtml}</div>
    </section>
    ${groupsHtml}
    <section class="card mod-group" data-mod-group>
      <h2>Siempre activo</h2>
      <p class="mod-group-desc">Estas funciones no se pueden apagar: son la base del panel.</p>
      <div class="mod-core-grid">${coreHtml}</div>
    </section>
    <script${nonce ? ` nonce="${escapeHtml(nonce)}"` : ''}>
      (function() {
        var searchInput = document.getElementById('mod-search-input');
        if (searchInput) {
          searchInput.addEventListener('input', function() {
            var q = searchInput.value.trim().toLowerCase();
            document.querySelectorAll('[data-mod-row]').forEach(function(row) {
              var hay = (row.getAttribute('data-name') || '') + ' ' + row.textContent.toLowerCase();
              row.classList.toggle('mod-hidden', q.length > 0 && hay.indexOf(q) === -1);
            });
            document.querySelectorAll('[data-mod-group]').forEach(function(group) {
              var visible = Array.prototype.some.call(group.querySelectorAll('[data-mod-row]'), function(row) {
                return !row.classList.contains('mod-hidden');
              });
              group.classList.toggle('mod-hidden', q.length > 0 && !visible);
            });
          });
        }

        function showToast(message, isError) {
          var toast = document.createElement('div');
          toast.textContent = message;
          toast.setAttribute('role', isError ? 'alert' : 'status');
          if (!isError) toast.setAttribute('aria-live', 'polite');
          toast.style.position = 'fixed';
          toast.style.bottom = '20px';
          toast.style.right = '20px';
          toast.style.zIndex = '10000';
          toast.style.padding = '12px 18px';
          toast.style.borderRadius = 'var(--radius-btn)';
          toast.style.color = 'var(--on-accent)';
          toast.style.background = isError ? 'var(--danger)' : 'var(--success)';
          toast.style.boxShadow = 'var(--shadow-card)';
          toast.style.fontSize = '0.9rem';
          toast.style.maxWidth = '320px';
          if (isError) {
            var closeBtn = document.createElement('button');
            closeBtn.textContent = 'Entendido';
            closeBtn.setAttribute('aria-label', 'Cerrar aviso');
            closeBtn.style.marginLeft = '12px';
            closeBtn.style.padding = '2px 10px';
            closeBtn.style.borderRadius = 'var(--radius-btn)';
            closeBtn.style.border = '1px solid var(--on-accent)';
            closeBtn.style.background = 'transparent';
            closeBtn.style.color = 'var(--on-accent)';
            closeBtn.style.cursor = 'pointer';
            closeBtn.addEventListener('click', function() { if (toast.parentNode) toast.parentNode.removeChild(toast); });
            toast.appendChild(closeBtn);
          } else {
            setTimeout(function() {
              toast.style.opacity = '0';
              setTimeout(function() { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 300);
            }, 4000);
          }
          document.body.appendChild(toast);
        }

        async function applyPreset(btn) {
          var label = btn.getAttribute('data-mod-preset-label') || 'preset';
          if (!(await confirmDialog({ message: 'Esto cambia varios módulos a la vez. ¿Continuar?', danger: true }))) return;
          btn.disabled = true;
          fetch('/admin/api/modules/preset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ preset: btn.getAttribute('data-mod-preset') })
          }).then(function(res) {
            if (!res.ok) throw new Error('No se pudo aplicar el preset.');
            showToast('Preset "' + label + '" aplicado.', false);
            setTimeout(function() { window.location.reload(); }, 800);
          }).catch(function(err) {
            showToast(err.message || 'No se pudo aplicar el preset.', true);
            btn.disabled = false;
          });
        }

        document.querySelectorAll('[data-mod-preset]').forEach(function(btn) {
          btn.addEventListener('click', function() { applyPreset(btn); });
        });

        var resetBtn = document.querySelector('[data-mod-reset]');
        if (resetBtn) {
          resetBtn.addEventListener('click', async function() {
            if (!(await confirmDialog({ message: 'Vas a restaurar todos los módulos a sus valores por defecto. ¿Continuar?', danger: true }))) return;
            resetBtn.disabled = true;
            fetch('/admin/api/modules/overrides', { method: 'DELETE' }).then(function(res) {
              if (!res.ok) throw new Error('No se pudieron restaurar los valores por defecto.');
              showToast('Módulos restaurados a los valores por defecto.', false);
              setTimeout(function() { window.location.reload(); }, 800);
            }).catch(function(err) {
              showToast(err.message || 'No se pudieron restaurar los valores por defecto.', true);
              resetBtn.disabled = false;
            });
          });
        }

        document.querySelectorAll('[data-mod-toggle]').forEach(function(input) {
          input.addEventListener('change', function() {
            var feature = input.getAttribute('data-mod-toggle');
            input.disabled = true;
            fetch('/admin/api/modules/' + encodeURIComponent(feature), {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ enabled: input.checked })
            }).then(function(res) {
              return res.json().then(function(data) {
                if (!res.ok) throw new Error((data && data.error) || 'No se pudo actualizar el módulo.');
                return data;
              });
            }).then(function(data) {
              var row = input.closest('.mod-row');
              if (row && data.module) {
                var badge = row.querySelector('[data-mod-badge]');
                var reason = row.querySelector('[data-mod-reason]');
                if (badge) badge.innerHTML = data.module.licenseAllowed
                  ? (data.module.state === 'on' ? '<span class="badge active">Activo</span>' : '<span class="badge inactive">Apagado</span>')
                  : '<span class="badge inactive">No incluido en tu plan</span>';
                if (reason) reason.textContent = data.module.reason || '';
              }
              showToast('Módulo actualizado.', false);
              input.disabled = false;
            }).catch(function(err) {
              input.checked = !input.checked;
              showToast(err.message || 'No se pudo actualizar el módulo.', true);
              input.disabled = false;
            });
          });
        });
      })();
    </script>
  `;
  return layout('Módulos', content, user, nonce);
}

/**
 * @summary Friendly 403 page for the feature gate (replaces a bare text 403).
 * @param user - Authenticated user context for the layout (optional).
 * @param nonce - `string` (optional) CSP nonce for trusted inline scripts.
 * @returns Full HTML page string.
 */
export function renderFeatureDisabledPage(
  user?: { username: string; role: string },
  nonce?: string,
): string {
  const content = `
    ${MOD_STYLES}
    <div class="card mod-disabled-page">
      <h1>Módulo no activado</h1>
      <p>Esta función no está activada. Podés activarla desde Módulos si tu plan la incluye.</p>
      <div class="mod-disabled-actions">
        <a href="/admin/modules"><button type="button">Ir a Módulos</button></a>
        <a href="/admin"><button type="button" class="secondary">Volver al panel</button></a>
      </div>
    </div>
  `;
  return layout('Módulo no activado', content, user, nonce);
}
