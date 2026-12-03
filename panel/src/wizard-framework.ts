/**
 * wizard-framework.ts - Reusable building blocks for step-by-step configuration wizards.
 *
 * A wizard is declared as a `Wizard` object containing ordered `WizardStep`
 * entries. Each step can use declarative `fields` or a custom `render` function
 * for full control over its body. The generic route handler in `index.ts`
 * consumes these definitions to drive progress, persistence, and navigation.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { layout, escapeHtml } from './views';

/**
 * WizardSelectOption - Single selectable entry for a `select` field.
 */
export interface WizardSelectOption {
  value: string;
  label: string;
}

/**
 * WizardField - Declarative input definition for a wizard step.
 */
export interface WizardField {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'url' | 'number' | 'password' | 'textarea' | 'select' | 'checkbox' | 'color' | 'file' | 'hidden' | 'range';
  value?: string | number | boolean;
  placeholder?: string;
  options?: WizardSelectOption[];
  help?: string;
  required?: boolean;
  rows?: number;
  min?: number;
  max?: number;
  step?: number;
}

/**
 * WizardStepContext - Runtime data supplied to custom step renderers.
 */
export interface WizardStepContext {
  wizardId: string;
  stepIndex: number;
  totalSteps: number;
  data: Record<string, any>;
  panelUrl: string;
  /**
   * CW-171: resultado del test de conexión LLM cuando el paso lo ejecuta.
   * Lo puebla el route GET /admin/wizard/:id antes de renderizar el paso
   * 'test' del wizard 'llm' con los datos ya guardados en wizard_progress.
   */
  llmTestResult?: { success: boolean; model?: string; text?: string; error?: string; skipped?: boolean };
  /**
   * Resultado del test de conexión de Reteia mailing cuando el paso 'test' del
   * wizard 'email-channel' lo ejecuta con la API key guardada en
   * wizard_progress. Solo se ejecuta cuando el proveedor es 'reteiamailing'.
   */
  mailingTestResult?: {
    success: boolean;
    profile?: { id?: number | string; name?: string; username?: string; email?: string; subscriptionType?: string };
    error?: string;
    skipped?: boolean;
  };
}

/**
 * WizardStep - A single page inside a wizard flow.
 */
export interface WizardStep {
  id: string;
  title: string;
  intro?: string;
  skippable?: boolean;
  fields?: WizardField[];
  /** Custom renderer for the step body. Takes precedence over `fields` when provided. */
  render?: (ctx: WizardStepContext) => string;
  /**
   * Optional visibility predicate evaluated against the wizard's saved data.
   * The step is shown only when `when` is absent or returns true for the
   * current data. Use it for provider-specific steps after the user picks a
   * provider in an earlier step.
   */
  when?: (data: Record<string, any>) => boolean;
}

/**
 * Wizard - Complete multi-step configuration flow.
 */
export interface Wizard {
  id: string;
  title: string;
  description: string;
  icon?: string;
  steps: WizardStep[];
  /**
   * Ruta a la que redirigir al finalizar (ej. la lista donde se administra lo
   * que el wizard creó). Default: índice de wizards (/admin/wizards).
   */
  doneUrl?: string;
}

/**
 * renderWizardProgress - Build the sidebar progress bar and step list.
 *
 * Computes completion percentage from the current step index and labels each
 * step as done, active, or pending for styling.
 *
 * @param steps - All steps in the wizard.
 * @param currentStep - Zero-based index of the step currently being displayed.
 * @returns HTML fragment for the progress widget.
 */
export function renderWizardProgress(steps: WizardStep[], currentStep: number): string {
  const pct = Math.round(((currentStep + 1) / steps.length) * 100);
  let html = '<div class="wizard-progress" aria-label="Progreso del wizard">';
  html += `<div class="wizard-progress-bar" style="--progress:${pct}%" role="progressbar" aria-valuenow="${currentStep + 1}" aria-valuemax="${steps.length}"><span>${pct}%</span></div>`;
  html += '<ol class="wizard-steps-list">';
  steps.forEach((step, idx) => {
    const state = idx < currentStep ? 'done' : idx === currentStep ? 'active' : 'pending';
    html += `<li class="wizard-step-item ${state}"><span class="wizard-step-number">${idx + 1}</span><span class="wizard-step-title">${escapeHtml(step.title)}</span></li>`;
  });
  html += '</ol></div>';
  return html;
}

/**
 * renderWizardLayout - Wrap a step body in the full admin panel chrome.
 *
 * Renders the hero header, sidebar progress, step form, and navigation buttons,
 * then delegates to the shared `layout` view for the surrounding page shell.
 *
 * @param wizard - Wizard definition being rendered.
 * @param stepIndex - Zero-based index of the current step.
 * @param bodyContent - Pre-rendered HTML for the step body.
 * @param user - Optional authenticated user for the page header.
 * @param formAction - Optional form target override for wizards served by
 *   dedicated routes (e.g. `/admin/byok`); defaults to the generic wizard POST.
 * @returns Complete page HTML.
 */
export function renderWizardLayout(
  wizard: Wizard,
  stepIndex: number,
  bodyContent: string,
  user?: { username: string; role: string },
  formAction?: string
): string {
  const step = wizard.steps[stepIndex];
  const title = `${wizard.title} · Paso ${stepIndex + 1} de ${wizard.steps.length}`;
  const progress = renderWizardProgress(wizard.steps, stepIndex);
  const nav = wizardStepNav(wizard, stepIndex);
  const content = `
    <style>${wizardCss()}</style>
    <section class="hero wizard-hero">
      ${wizard.icon ? `<div class="wizard-icon">${wizard.icon}</div>` : ''}
      <h1>${escapeHtml(wizard.title)}</h1>
      <p>${escapeHtml(wizard.description)}</p>
    </section>
    <div class="wizard-layout">
      <aside class="wizard-sidebar">${progress}</aside>
      <main class="wizard-main">
        <form method="POST" action="${escapeHtml(formAction || `/admin/wizard/${wizard.id}`)}" enctype="multipart/form-data" class="wizard-form" data-wizard-id="${wizard.id}">
          <input type="hidden" name="_step" value="${stepIndex}">
          <div class="wizard-step-header">
            <span class="wizard-step-badge">Paso ${stepIndex + 1} de ${wizard.steps.length}</span>
            <h2>${escapeHtml(step.title)}</h2>
            ${step.intro ? `<p class="wizard-intro">${step.intro}</p>` : ''}
          </div>
          <div class="wizard-step-body">
            ${bodyContent}
          </div>
          <div class="wizard-actions">
            ${nav}
          </div>
        </form>
      </main>
    </div>
  `;
  return layout(title, content, user);
}

/**
 * wizardStepNav - Build the Previous / Skip / Next navigation buttons for a step.
 *
 * @param wizard - Wizard definition being rendered.
 * @param stepIndex - Zero-based index of the current step.
 * @returns HTML fragment containing the navigation controls.
 */
export function wizardStepNav(wizard: Wizard, stepIndex: number): string {
  const step = wizard.steps[stepIndex];
  const total = wizard.steps.length;
  const prev = stepIndex > 0
    ? `<button type="submit" name="_action" value="prev" class="secondary">← Anterior</button>`
    : `<a href="/admin/wizards" class="button secondary">Cancelar</a>`;
  const skip = step.skippable
    ? `<button type="submit" name="_action" value="skip" class="secondary wizard-skip">Saltar este paso</button>`
    : '';
  const next = stepIndex < total - 1
    ? `<button type="submit" name="_action" value="next" class="wizard-next">Siguiente →</button>`
    : `<button type="submit" name="_action" value="finish" class="wizard-finish">Guardar y finalizar</button>`;
  return `<div class="wizard-nav">${prev}${skip}${next}</div>`;
}

/**
 * renderWizardFields - Render every declarative field in a step.
 * @param fields - Field definitions for the step.
 * @param data - Current form data used to populate values.
 * @returns Concatenated HTML for all fields.
 */
export function renderWizardFields(fields: WizardField[], data: Record<string, any>): string {
  return fields.map(f => renderWizardField(f, data)).join('\n');
}

/**
 * fieldValue - Resolve the effective display value for a field.
 *
 * Submitted data takes precedence over the static default defined on the field.
 *
 * @param f - Field definition.
 * @param data - Current form data.
 * @returns String representation of the value, or an empty string.
 */
function fieldValue(f: WizardField, data: Record<string, any>): string {
  const val = data[f.name];
  if (val !== undefined && val !== null) return String(val);
  if (f.value !== undefined && f.value !== null) return String(f.value);
  return '';
}

/**
 * renderWizardField - Convert a single `WizardField` into its HTML control.
 *
 * Dispatches on `f.type` to produce the appropriate input, textarea, select,
 * checkbox, range, or file element. All dynamic text is escaped to prevent
 * injection through field metadata.
 *
 * @param f - Field definition.
 * @param data - Current form data used to populate the value.
 * @returns HTML for the labeled form control.
 */
export function renderWizardField(f: WizardField, data: Record<string, any>): string {
  const id = `field-${f.name}`;
  const value = fieldValue(f, data);
  const requiredAttr = f.required ? 'required' : '';
  const help = f.help ? `<p class="field-help">${f.help}</p>` : '';
  const label = `<label for="${id}">${escapeHtml(f.label)}${f.required ? ' <span class="required">*</span>' : ''}</label>`;
  let input = '';
  const type = f.type || 'text';

  switch (type) {
    case 'textarea':
      input = `<textarea id="${id}" name="${f.name}" rows="${f.rows || 4}" placeholder="${escapeHtml(f.placeholder || '')}" ${requiredAttr}>${escapeHtml(value)}</textarea>`;
      break;
    case 'select':
      input = `<select id="${id}" name="${f.name}" ${requiredAttr}>`;
      input += f.options?.map(o => `<option value="${escapeHtml(o.value)}" ${value === o.value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('') || '';
      input += '</select>';
      break;
    case 'checkbox': {
      // fieldValue() stringifies booleans ('false' is truthy as a string),
      // which would mark an explicit false as checked. Read the raw value
      // (data first, then the field default) and normalize the common
      // checkbox representations.
      const raw = data[f.name] !== undefined && data[f.name] !== null ? data[f.name] : f.value;
      const checked = raw === true || raw === 1 || raw === '1' || raw === 'on' || raw === 'true';
      input = `<label class="checkbox-label"><input type="checkbox" id="${id}" name="${f.name}" value="1" ${checked ? 'checked' : ''}> <span>${escapeHtml(f.placeholder || 'Habilitar')}</span></label>`;
      break;
    }
    case 'range':
      input = `<input type="range" id="${id}" name="${f.name}" min="${f.min ?? 0}" max="${f.max ?? 1}" step="${f.step ?? 0.1}" value="${escapeHtml(value)}" data-mirror-next>
               <output class="range-output">${escapeHtml(value)}</output>`;
      break;
    case 'file':
      input = `<input type="file" id="${id}" name="${f.name}" ${requiredAttr}>`;
      break;
    default:
      input = `<input type="${type}" id="${id}" name="${f.name}" value="${escapeHtml(value)}" placeholder="${escapeHtml(f.placeholder || '')}" ${requiredAttr}>`;
  }

  return `<div class="form-group field-type-${type}">${label}${input}${help}</div>`;
}

/**
 * infoBox - Render a styled notice box with an icon and title.
 *
 * The inner `content` is inserted verbatim; callers must escape it if needed.
 *
 * @param type - Semantic variant controlling the accent color and icon.
 * @param title - Heading text for the box.
 * @param content - HTML body of the box.
 * @returns HTML fragment for the notice box.
 */
export function infoBox(type: 'info' | 'tip' | 'warning' | 'success', title: string, content: string): string {
  const emoji = { info: 'ℹ️', tip: '💡', warning: '⚠️', success: '✅' }[type];
  return `
    <div class="info-box info-box-${type}">
      <strong>${emoji} ${escapeHtml(title)}</strong>
      <div>${content}</div>
    </div>
  `;
}

/**
 * officialLink - Render a styled external link to an official provider page.
 * @param url - Destination URL.
 * @param text - Link text.
 * @returns HTML anchor with safe target and rel attributes.
 */
export function officialLink(url: string, text: string): string {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="official-link">🔗 ${escapeHtml(text)}</a>`;
}

/**
 * externalLink - Render a plain external link arrow.
 * @param url - Destination URL.
 * @param text - Link text.
 * @returns HTML anchor with safe target and rel attributes.
 */
export function externalLink(url: string, text: string): string {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)} →</a>`;
}

/**
 * redirectUrlBox - Render a read-only redirect URI with a copy-to-clipboard button.
 *
 * The copy button uses `data-copy` handled by the global delegated listener in
 * the layout script (src/views.ts), so it works under the strict CSP that
 * blocks inline onclick handlers and falls back to execCommand when the
 * Clipboard API is unavailable.
 *
 * @param url - Redirect URI to display.
 * @param label - Label for the field; defaults to the Spanish UI text.
 * @returns HTML fragment for the URI box.
 */
export function redirectUrlBox(url: string, label = 'Redirect URI exacta'): string {
  return `
    <div class="redirect-uri-box">
      <label>${escapeHtml(label)}</label>
      <div class="redirect-uri-row">
        <code>${escapeHtml(url)}</code>
        <button type="button" class="secondary" data-copy="${escapeHtml(url)}">Copiar</button>
      </div>
    </div>
  `;
}

/**
 * placeholderScreenshot - Render an illustrative placeholder image block.
 *
 * This is a visual reminder for administrators to replace the placeholder with
 * a real screenshot after completing provider configuration.
 *
 * @param label - Caption displayed inside the placeholder.
 * @returns HTML fragment for the placeholder.
 */
export function placeholderScreenshot(label: string): string {
  return `
    <div class="placeholder-screenshot" aria-label="Captura de pantalla ilustrativa">
      <div class="placeholder-frame">
        <span>📷 ${escapeHtml(label)}</span>
        <small>Esta imagen es ilustrativa; reemplazala por una captura real en producción.</small>
      </div>
    </div>
  `;
}

/**
 * stepList - Render an ordered list of instruction strings.
 * @param items - List entries.
 * @returns HTML ordered list fragment.
 */
export function stepList(items: string[]): string {
  return `<ol class="wizard-step-instructions">${items.map(i => `<li>${i}</li>`).join('')}</ol>`;
}

/**
 * codeBlock - Render an escaped code snippet inside a styled pre block.
 * @param code - Source code to display.
 * @param lang - Optional language class suffix.
 * @returns HTML code block fragment.
 */
export function codeBlock(code: string, lang = ''): string {
  return `<pre class="code-block${lang ? ` language-${lang}` : ''}"><code>${escapeHtml(code)}</code></pre>`;
}

/**
 * variableTag - Render a template-variable placeholder tag.
 * @param name - Variable name.
 * @returns HTML code element wrapping the variable.
 */
export function variableTag(name: string): string {
  return `<code class="var-tag">{{${escapeHtml(name)}}}</code>`;
}

/**
 * wizardCss - Return the stylesheet used by all wizard pages.
 *
 * This keeps wizard-specific styles self-contained and avoids adding a separate
 * CSS file to the build. CSS custom properties fall back to dark-mode defaults.
 *
 * @returns CSS rules as a single string.
 */
export function wizardCss(): string {
  return `
    .wizard-hero { padding-bottom: 12px; }
    .wizard-hero .wizard-icon { margin-bottom: 12px; color: var(--cyan, #06b6d4); }
    .wizard-hero .wizard-icon svg { width: 40px; height: 40px; }
    .wizard-layout { display: grid; grid-template-columns: 280px 1fr; gap: 24px; align-items: start; }
    @media (max-width: 900px) { .wizard-layout { grid-template-columns: 1fr; } }
    .wizard-sidebar { position: sticky; top: 20px; }
    .wizard-progress { background: var(--card-bg, #0f172a); border: 1px solid var(--border, #1e293b); border-radius: 12px; padding: 16px; }
    .wizard-progress-bar { height: 8px; background: var(--border, #1e293b); border-radius: 4px; margin-bottom: 16px; overflow: hidden; position: relative; }
    .wizard-progress-bar::before { content: ''; position: absolute; inset: 0; width: var(--progress); background: linear-gradient(90deg, var(--cyan, #06b6d4), var(--purple, #8b5cf6)); transition: width .3s ease; }
    .wizard-progress-bar span { display: none; }
    .wizard-steps-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .wizard-step-item { display: flex; align-items: center; gap: 10px; font-size: 0.9rem; color: var(--muted, #94a3b8); }
    .wizard-step-item.active { color: var(--text, #f8fafc); font-weight: 600; }
    .wizard-step-item.done { color: var(--success, #22c55e); }
    .wizard-step-number { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font-size: 0.8rem; background: var(--border, #1e293b); }
    .wizard-step-item.active .wizard-step-number { background: var(--cyan, #06b6d4); color: #000; }
    .wizard-step-item.done .wizard-step-number { background: var(--success, #22c55e); color: #000; }
    .wizard-main { background: var(--card-bg, #0f172a); border: 1px solid var(--border, #1e293b); border-radius: 12px; padding: 24px; }
    .wizard-step-badge { display: inline-block; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--cyan, #06b6d4); margin-bottom: 8px; }
    .wizard-step-header h2 { margin: 0 0 8px; }
    .wizard-intro { color: var(--muted, #94a3b8); margin-bottom: 20px; }
    .wizard-step-body { margin: 20px 0; }
    .wizard-actions { margin-top: 24px; }
    .wizard-nav { display: flex; gap: 12px; flex-wrap: wrap; justify-content: space-between; }
    .wizard-nav .wizard-next, .wizard-nav .wizard-finish { margin-left: auto; }
    .wizard-skip { margin-left: auto; }
    .info-box { border-left: 4px solid; border-radius: 8px; padding: 14px 16px; margin: 16px 0; background: rgba(255,255,255,0.03); }
    .info-box-info { border-color: var(--cyan, #06b6d4); }
    .info-box-tip { border-color: var(--success, #22c55e); }
    .info-box-warning { border-color: var(--warning, #f59e0b); }
    .info-box-success { border-color: var(--success, #22c55e); }
    .official-link { display: inline-flex; align-items: center; gap: 6px; margin: 4px 0; }
    .redirect-uri-box { background: var(--bg, #020617); border: 1px dashed var(--border, #1e293b); border-radius: 8px; padding: 14px; margin: 14px 0; }
    .redirect-uri-box label { display: block; font-size: 0.85rem; color: var(--muted, #94a3b8); margin-bottom: 6px; }
    .redirect-uri-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .redirect-uri-row code { flex: 1; min-width: 240px; word-break: break-all; background: var(--card-bg, #0f172a); padding: 8px 10px; border-radius: 6px; }
    .placeholder-screenshot { margin: 16px 0; }
    .placeholder-frame { border: 2px dashed var(--border, #1e293b); border-radius: 10px; padding: 28px; text-align: center; color: var(--muted, #94a3b8); display: flex; flex-direction: column; gap: 6px; }
    .placeholder-frame span { font-size: 1.1rem; }
    .placeholder-frame small { font-size: 0.8rem; }
    .wizard-step-instructions { margin: 12px 0 12px 18px; color: var(--text, #f8fafc); }
    .wizard-step-instructions li { margin-bottom: 8px; }
    .var-tag { background: rgba(6,182,212,0.12); color: var(--cyan, #06b6d4); padding: 2px 6px; border-radius: 4px; font-size: 0.9em; }
    .code-block { background: var(--bg, #020617); border: 1px solid var(--border, #1e293b); border-radius: 8px; padding: 14px; overflow-x: auto; font-size: 0.9rem; }
    .field-help { font-size: 0.85rem; color: var(--muted, #94a3b8); margin: 6px 0 0; }
    .range-output { display: inline-block; min-width: 40px; text-align: center; margin-left: 8px; }
  `;
}

/**
 * parseStepFields - Extract and normalize values submitted for a declarative step.
 *
 * Accepts either a browser `FormData` object or a plain record and coerces values
 * according to the declared field type: checkboxes become booleans, numeric
 * inputs become numbers, and everything else is kept as a string.
 *
 * @param fields - Declarative field definitions for the step.
 * @param formData - Raw submitted data.
 * @returns Normalized key/value record ready for persistence.
 */
export function parseStepFields(fields: WizardField[], formData: FormData | Record<string, any>): Record<string, any> {
  const data: Record<string, any> = {};
  const get = (name: string) => {
    if (formData instanceof FormData) {
      const v = formData.get(name);
      return v === null ? undefined : v;
    }
    return formData[name];
  };
  for (const f of fields || []) {
    const raw = get(f.name);
    if (f.type === 'checkbox') {
      // Normalize common checkbox submission values across form libraries.
      data[f.name] = raw === '1' || raw === true || raw === 'on';
    } else if (f.type === 'number' || f.type === 'range') {
      data[f.name] = raw === undefined || raw === '' ? '' : Number(raw);
    } else {
      data[f.name] = raw === undefined ? '' : String(raw);
    }
  }
  return data;
}

/**
 * renderStepBody - Render the body of a wizard step.
 *
 * Prefers a custom `render` function when defined; otherwise falls back to the
 * declarative `fields`. If neither is provided, an informational placeholder is
 * returned so the wizard still renders.
 *
 * @param step - Step definition to render.
 * @param ctx - Runtime context passed to custom renderers.
 * @returns HTML body for the step.
 */
export function renderStepBody(step: WizardStep, ctx: WizardStepContext): string {
  if (step.render) return step.render(ctx);
  if (step.fields) return renderWizardFields(step.fields, ctx.data);
  return infoBox('info', 'Paso vacío', 'Este paso no tiene campos ni contenido personalizado.');
}

/**
 * filterWizardSteps - Resolve the visible steps for the current wizard data.
 *
 * A step is visible when it has no `when` predicate or when the predicate
 * returns true for the given data. Wizards that never declare `when` get
 * their full step list back unchanged.
 *
 * @param steps - All steps declared in the wizard.
 * @param data - Saved wizard progress data (or submitted form data).
 * @returns The subset of steps that should render and be navigable.
 */
export function filterWizardSteps(steps: WizardStep[], data: Record<string, any>): WizardStep[] {
  return steps.filter((s) => !s.when || s.when(data));
}
