/**
 * coediting-views.ts - Client-side co-editing module for the draft composer.
 *
 * Exports a helper that returns an inline `<script>` fragment ready to embed in
 * composer pages. The script opens an SSE stream to /admin/api/coediting/stream,
 * renders remote cursors as colored labels, applies incoming field edits with a
 * debounce, and publishes local cursor/field changes to the server.
 *
 * UI strings are in Spanish. Code comments are in English.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/**
 * @summary A single synced field: logical name plus the CSS selector of the
 * control that represents it in the page.
 */
export interface CoeditingField {
  /** Field name sent to the co-editing API (e.g. 'title', 'content'). */
  name: string;
  /** CSS selector of the input/textarea/contenteditable for this field. */
  selector: string;
}

/**
 * Returns the inline co-editing script for a given draft and current user.
 *
 * CW-202 (agente MEDIA): acepta selectores explícitos por campo para poder
 * apuntar a controles concretos de cada página (p. ej. el composer de
 * revisión) y soporta editores contenteditable, no solo inputs/textareas.
 *
 * @param draftId - Draft identifier rendered into the script.
 * @param user - Current user context ({ id, username }).
 * @param fields - Fields to sync; plain names keep the legacy `#draft-<name>,
 *   `[name="<name>"]` selector, objects carry an explicit selector.
 * @returns HTML `<script>` fragment to embed in the composer page.
 */
export function coeditingComposerScript(
  draftId: number,
  user: { id: number; username: string },
  fields: Array<string | CoeditingField> = ['title', 'content']
): string {
  const fieldMap: CoeditingField[] = fields.map((entry) =>
    typeof entry === 'string'
      ? { name: entry, selector: `#draft-${entry}, [name="${entry}"]` }
      : entry
  );

  return `
<script>
(function() {
  const draftId = ${JSON.stringify(draftId)};
  const currentUser = ${JSON.stringify(user.username).replace(/</g, '\\u003c')};
  const currentUserId = ${JSON.stringify(user.id)};
  const csrfToken = (document.cookie.match(/csrf_token=([^;]+)/) || [])[1] || '';
  const apiHeaders = { 'x-csrf-token': csrfToken, 'Content-Type': 'application/json' };
  const fieldMap = ${JSON.stringify(fieldMap).replace(/</g, '\\u003c')};

  // Pending remote edits debounce timer per field.
  const pendingEdits = {};

  function colorForUsername(username) {
    const colors = ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#1abc9c', '#e91e63', '#00bcd4'];
    let hash = 0;
    for (let i = 0; i < username.length; i++) {
      hash = username.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }

  function findField(name) {
    const entry = fieldMap.find(function(f) { return f.name === name; });
    if (!entry) return null;
    return document.querySelector(entry.selector);
  }

  // CW-202: los campos pueden ser inputs/textareas o editores contenteditable
  // (p. ej. el composer WYSIWYG de la página de revisión).
  function readFieldValue(input) {
    if (!input) return '';
    return 'value' in input ? input.value : (input.textContent || '');
  }

  function writeFieldValue(input, value) {
    if ('value' in input) input.value = value;
    else input.textContent = value;
  }

  function sendCursorPosition(fieldName, start, end) {
    fetch('/admin/api/coediting/cursor', {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        draft_id: draftId,
        cursor_range: { field: fieldName, start: start, end: end }
      })
    }).catch(function() {});
  }

  function sendFieldEdit(fieldName, value) {
    fetch('/admin/api/coediting/field', {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({ draft_id: draftId, field_name: fieldName, value: value })
    }).catch(function() {});
  }

  function getSelectionRange(input) {
    if (typeof input.selectionStart === 'number') {
      return { start: input.selectionStart, end: input.selectionEnd };
    }
    // Contenteditable: no expone selectionStart; se reporta origen.
    return { start: 0, end: 0 };
  }

  function createCursorLabel(username) {
    const existing = document.getElementById('coediting-cursor-' + username);
    if (existing) return existing;
    const label = document.createElement('span');
    label.id = 'coediting-cursor-' + username;
    label.className = 'coediting-cursor-label';
    label.textContent = username;
    label.style.cssText =
      'position:absolute;z-index:50;padding:2px 6px;border-radius:4px;font-size:11px;' +
      'font-weight:bold;color:#fff;pointer-events:none;white-space:nowrap;';
    return label;
  }

  function updateCursorLabel(username, fieldName, start, end) {
    const input = findField(fieldName);
    if (!input || !input.parentElement) return;
    const label = createCursorLabel(username);
    label.style.backgroundColor = colorForUsername(username);
    input.parentElement.style.position = 'relative';
    input.parentElement.appendChild(label);
    // Approximate vertical placement near the active line.
    const lineHeight = parseFloat(getComputedStyle(input).lineHeight) || 20;
    const rows = readFieldValue(input).slice(0, start).split('\\n').length;
    label.style.top = ((rows - 1) * lineHeight + 4) + 'px';
    label.style.left = '8px';
    label.title = username + ' está editando aquí';
  }

  function removeCursorLabel(username) {
    const label = document.getElementById('coediting-cursor-' + username);
    if (label) label.remove();
  }

  function applyRemoteFieldEdit(username, fieldName, value) {
    const input = findField(fieldName);
    if (!input) return;
    // Avoid overwriting the field while the local user is actively typing in it.
    if (document.activeElement === input) return;
    clearTimeout(pendingEdits[fieldName]);
    pendingEdits[fieldName] = setTimeout(function() {
      writeFieldValue(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      showRemoteEditNotice(username, fieldName);
    }, 250);
  }

  function showRemoteEditNotice(username, fieldName) {
    const container = document.getElementById('coediting-notices') || createNoticeContainer();
    const id = 'coediting-notice-' + fieldName;
    let notice = document.getElementById(id);
    if (!notice) {
      notice = document.createElement('div');
      notice.id = id;
      notice.className = 'alert info';
      container.appendChild(notice);
    }
    notice.textContent = username + ' actualizó el campo "' + fieldName + '"';
    clearTimeout(notice.dataset.timer);
    notice.dataset.timer = setTimeout(function() { notice.remove(); }, 3000);
  }

  function createNoticeContainer() {
    let container = document.getElementById('coediting-notices');
    if (container) return container;
    container = document.createElement('div');
    container.id = 'coediting-notices';
    const banner = document.getElementById('collision-lock-banner-container');
    if (banner && banner.parentElement) {
      banner.parentElement.insertBefore(container, banner.nextSibling);
    } else {
      document.body.insertBefore(container, document.body.firstChild);
    }
    return container;
  }

  function attachLocalListeners() {
    fieldMap.forEach(function(entry) {
      const input = findField(entry.name);
      if (!input) return;
      input.addEventListener('selectionchange', function() {
        const range = getSelectionRange(input);
        sendCursorPosition(entry.name, range.start, range.end);
      });
      input.addEventListener('keyup', function() {
        const range = getSelectionRange(input);
        sendCursorPosition(entry.name, range.start, range.end);
      });
      input.addEventListener('input', function() {
        sendFieldEdit(entry.name, readFieldValue(input));
      });
    });
  }

  function initCoeditingStream() {
    const source = new EventSource('/admin/api/coediting/stream?draft_id=' + encodeURIComponent(draftId));
    source.onmessage = function(event) {
      try {
        const data = JSON.parse(event.data);
        if (data.username === currentUser) return;
        if (data.type === 'cursor-moved' && data.cursorRange) {
          updateCursorLabel(data.username, data.cursorRange.field, data.cursorRange.start, data.cursorRange.end);
        } else if (data.type === 'field-edited') {
          applyRemoteFieldEdit(data.username, data.fieldName, data.value);
        } else if (data.type === 'lock-acquired') {
          showRemoteEditNotice(data.username, 'lock');
        } else if (data.type === 'lock-released') {
          removeCursorLabel(data.username);
        }
      } catch (e) {}
    };
    source.onerror = function() {};
  }

  attachLocalListeners();
  initCoeditingStream();
})();
</script>
  `;
}
