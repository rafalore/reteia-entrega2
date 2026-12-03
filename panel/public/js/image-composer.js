// Image composer editor behaviors: layer list, preview stage and save/render
// actions. Server data arrives via data-* attributes on this script tag
// (see imageEditorPage in src/views.ts).
(() => {
  const scriptEl = document.currentScript;
  const dataset = (scriptEl && scriptEl.dataset) || {};
  const initialLayers = JSON.parse(dataset.layers || '[]');
  const compositionId = dataset.compositionId || '';
  let layers = initialLayers.map(function(l) {
    return {
      type: l.type || 'text',
      text: l.text || '',
      src: l.src || '',
      shape: l.shape || 'rectangle',
      x: Number(l.x) || 0,
      y: Number(l.y) || 0,
      width: l.width === undefined ? (l.type === 'shape' ? 100 : 64) : Number(l.width),
      height: l.height === undefined ? (l.type === 'shape' ? 100 : 64) : Number(l.height),
      fontSize: Number(l.fontSize) || 32,
      color: l.color || (l.type === 'shape' ? '#000000' : '#ffffff'),
      fontFamily: l.fontFamily || 'sans-serif',
      bold: !!l.bold,
      opacity: l.opacity === undefined ? (l.type === 'shape' ? 0.5 : 1) : Number(l.opacity)
    };
  });

  function getCsrfToken() {
    const m = document.cookie.match(/csrf_token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function escapeCss(str) { return String(str ?? '').replace(/["'<>()]/g, ''); }
  function buildLayerDiv(layer) {
    if (layer.type === 'text') {
      return '<div style="position:absolute; left:' + layer.x + 'px; top:' + layer.y + 'px; font-size:' + layer.fontSize + 'px; color:' + escapeCss(layer.color) + '; font-family:' + escapeCss(layer.fontFamily) + '; font-weight:' + (layer.bold ? 'bold' : 'normal') + '; white-space:nowrap; opacity:' + layer.opacity + ';">' + escapeHtml(layer.text) + '</div>';
    } else if (layer.type === 'image') {
      return '<img src="' + escapeHtml(layer.src) + '" style="position:absolute; left:' + layer.x + 'px; top:' + layer.y + 'px; width:' + layer.width + 'px; height:' + layer.height + 'px; opacity:' + layer.opacity + '; object-fit:contain;">';
    } else {
      return '<div style="position:absolute; left:' + layer.x + 'px; top:' + layer.y + 'px; width:' + layer.width + 'px; height:' + layer.height + 'px; background:' + escapeCss(layer.color) + '; opacity:' + layer.opacity + '; border-radius:' + (layer.shape === 'ellipse' ? '50%' : '0') + ';"></div>';
    }
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function renderPreview() {
    const stage = document.getElementById('preview-stage');
    if (!stage) return;
    const base = document.getElementById('comp-base').value;
    const w = parseInt(document.getElementById('comp-width').value, 10) || 1024;
    const h = parseInt(document.getElementById('comp-height').value, 10) || 1024;
    stage.style.width = w + 'px';
    stage.style.height = h + 'px';
    stage.style.backgroundImage = 'url(' + JSON.stringify(base) + ')';
    stage.innerHTML = layers.map(buildLayerDiv).join('');
  }

  function updateLayer(index, key, value) {
    if (layers[index]) {
      layers[index][key] = value;
      renderLayerForm();
      renderPreview();
    }
  }

  function updateLayerType(index, newType) {
    if (layers[index]) {
      layers[index] = {
        type: newType,
        x: layers[index].x || 0,
        y: layers[index].y || 0,
        opacity: newType === 'shape' ? 0.5 : 1,
        ...(newType === 'text' ? { text: '', fontSize: 32, color: '#ffffff', fontFamily: 'sans-serif', bold: false } : {}),
        ...(newType === 'image' ? { src: '', width: 100, height: 100 } : {}),
        ...(newType === 'shape' ? { shape: 'rectangle', width: 100, height: 100, color: '#000000' } : {})
      };
      renderLayerForm();
      renderPreview();
    }
  }

  function moveLayer(index, dir) {
    const newIndex = index + dir;
    if (newIndex >= 0 && newIndex < layers.length) {
      const tmp = layers[index];
      layers[index] = layers[newIndex];
      layers[newIndex] = tmp;
      renderLayerForm();
      renderPreview();
    }
  }

  function deleteLayer(index) {
    layers.splice(index, 1);
    renderLayerForm();
    renderPreview();
  }

  function addLayer(layer) {
    layers.push(layer);
    renderLayerForm();
    renderPreview();
  }

  window.addTextLayer = function() {
    addLayer({ type: 'text', text: 'Nuevo texto', x: 50, y: 50, fontSize: 32, color: '#ffffff', fontFamily: 'sans-serif', bold: false, opacity: 1 });
  };
  window.addImageLayer = function() {
    addLayer({ type: 'image', src: '/static/logo.png', x: 50, y: 50, width: 100, height: 100, opacity: 1 });
  };
  window.addShapeLayer = function() {
    addLayer({ type: 'shape', shape: 'rectangle', x: 50, y: 50, width: 100, height: 100, color: '#000000', opacity: 0.5 });
  };
  window.updateLayer = updateLayer;
  window.updateLayerType = updateLayerType;
  window.moveLayer = moveLayer;
  window.deleteLayer = deleteLayer;

  function layerAttrs(index, key, kind) {
    return ' data-layer-index="' + index + '" data-layer-key="' + key + '" data-layer-kind="' + kind + '"';
  }

  function renderLayerForm() {
    const list = document.getElementById('layers-list');
    if (!list) return;
    if (!layers.length) {
      list.innerHTML = '<p style="color:var(--muted)">No hay capas.</p>';
      return;
    }
    list.innerHTML = layers.map(function(layer, index) {
      const type = layer.type;
      let specific = '';
      if (type === 'text') {
        specific = '<label>Texto</label><input type="text" class="layer-text" value="' + escapeHtml(layer.text || '') + '"' + layerAttrs(index, 'text', 'text') + '>';
      } else if (type === 'image') {
        specific = '<label>Src</label><input type="text" class="layer-src" value="' + escapeHtml(layer.src || '') + '"' + layerAttrs(index, 'src', 'text') + '>';
      } else {
        specific = '<label>Forma</label><select class="layer-shape"' + layerAttrs(index, 'shape', 'text') + '><option value="rectangle" ' + (layer.shape === 'rectangle' ? 'selected' : '') + '>Rectángulo</option><option value="ellipse" ' + (layer.shape === 'ellipse' ? 'selected' : '') + '>Elipse</option></select>';
      }
      const sizeFields = type !== 'text' ? '<label>Ancho</label><input type="number" class="layer-w" value="' + (Number(layer.width) || (type === 'shape' ? 100 : 64)) + '"' + layerAttrs(index, 'width', 'number') + '><label>Alto</label><input type="number" class="layer-h" value="' + (Number(layer.height) || (type === 'shape' ? 100 : 64)) + '"' + layerAttrs(index, 'height', 'number') + '>' : '';
      const textFields = type === 'text' ? '<label>Tamaño fuente</label><input type="number" class="layer-fontsize" value="' + (Number(layer.fontSize) || 32) + '"' + layerAttrs(index, 'fontSize', 'number') + '><label>Color</label><input type="color" class="layer-color" value="' + escapeHtml(layer.color || '#ffffff') + '"' + layerAttrs(index, 'color', 'text') + '><label>Fuente</label><input type="text" class="layer-fontfamily" value="' + escapeHtml(layer.fontFamily || 'sans-serif') + '"' + layerAttrs(index, 'fontFamily', 'text') + '><label style="grid-column: span 2;"><input type="checkbox" class="layer-bold" ' + (layer.bold ? 'checked' : '') + layerAttrs(index, 'bold', 'bool') + '> Negrita</label>' : '';
      const shapeColor = type === 'shape' ? '<label>Color</label><input type="color" class="layer-color" value="' + escapeHtml(layer.color || '#000000') + '"' + layerAttrs(index, 'color', 'text') + '>' : '';
      const opacityDefault = layer.opacity === undefined ? (type === 'shape' ? 0.5 : 1) : layer.opacity;
      const moveBtns = '<button type="button" class="secondary small layer-move-up" data-layer-index="' + index + '" ' + (index === 0 ? 'disabled' : '') + '>↑</button><button type="button" class="secondary small layer-move-down" data-layer-index="' + index + '" ' + (index === layers.length - 1 ? 'disabled' : '') + '>↓</button><button type="button" class="danger small layer-delete" data-layer-index="' + index + '">×</button>';
      return '<div class="layer-card" data-index="' + index + '" data-type="' + type + '"><div class="layer-header"><strong>#' + (index + 1) + ' ' + (type === 'text' ? 'Texto' : type === 'image' ? 'Imagen' : 'Forma') + '</strong>' + moveBtns + '</div><div class="layer-grid"><label>Tipo</label><select' + layerAttrs(index, 'type', 'type') + '><option value="text" ' + (type === 'text' ? 'selected' : '') + '>Texto</option><option value="image" ' + (type === 'image' ? 'selected' : '') + '>Imagen</option><option value="shape" ' + (type === 'shape' ? 'selected' : '') + '>Forma</option></select>' + specific + '<label>X</label><input type="number" class="layer-x" value="' + (Number(layer.x) || 0) + '"' + layerAttrs(index, 'x', 'number') + '><label>Y</label><input type="number" class="layer-y" value="' + (Number(layer.y) || 0) + '"' + layerAttrs(index, 'y', 'number') + '>' + sizeFields + textFields + shapeColor + '<label>Opacidad</label><input type="number" step="0.1" min="0" max="1" class="layer-opacity" value="' + opacityDefault + '"' + layerAttrs(index, 'opacity', 'number') + '></div></div>';
    }).join('');
  }

  /* Delegated listeners for the layer form fields (replaces inline
     oninput/onchange/onclick handlers, blocked under a strict CSP). */
  function handleLayerField(ev, isChange) {
    const el = ev.target;
    if (!el || !el.dataset || el.dataset.layerIndex === undefined || !el.dataset.layerKey) return;
    const index = Number(el.dataset.layerIndex);
    const kind = el.dataset.layerKind;
    if (isChange) {
      if (kind === 'type') return updateLayerType(index, el.value);
      if (kind === 'bool') return updateLayer(index, el.dataset.layerKey, el.checked);
    } else if (kind === 'text' || kind === 'number') {
      return updateLayer(index, el.dataset.layerKey, kind === 'number' ? Number(el.value) : el.value);
    }
  }
  const layersList = document.getElementById('layers-list');
  if (layersList) {
    layersList.addEventListener('input', function(ev) { handleLayerField(ev, false); });
    layersList.addEventListener('change', function(ev) { handleLayerField(ev, true); });
    layersList.addEventListener('click', function(ev) {
      const t = ev.target;
      const up = t && t.closest ? t.closest('.layer-move-up') : null;
      if (up) return moveLayer(Number(up.getAttribute('data-layer-index')), -1);
      const down = t && t.closest ? t.closest('.layer-move-down') : null;
      if (down) return moveLayer(Number(down.getAttribute('data-layer-index')), 1);
      const del = t && t.closest ? t.closest('.layer-delete') : null;
      if (del) return deleteLayer(Number(del.getAttribute('data-layer-index')));
    });
  }

  window.saveComposition = async function() {
    const name = document.getElementById('comp-name').value.trim();
    const baseImagePath = document.getElementById('comp-base').value.trim();
    const width = parseInt(document.getElementById('comp-width').value, 10) || 1024;
    const height = parseInt(document.getElementById('comp-height').value, 10) || 1024;
    if (!name) return alert('El nombre es obligatorio');
    if (!baseImagePath) return alert('La imagen base es obligatoria');
    const payload = { id: compositionId || undefined, name, base_image_path: baseImagePath, width, height, layers };
    try {
      const res = await fetch('/admin/image-editor/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': getCsrfToken() },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        window.location.href = data.redirect || '/admin/image-editor';
      } else {
        alert('Error guardando: ' + (data.error || 'desconocido'));
      }
    } catch (e) {
      alert('Error de red guardando');
    }
  };

  window.renderComposition = async function() {
    if (!compositionId) return alert('Guardá primero la composición');
    const btn = document.getElementById('render-composition-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Renderizando...'; }
    try {
      const res = await fetch('/admin/image-editor/' + compositionId + '/render', {
        method: 'POST',
        headers: { 'x-csrf-token': getCsrfToken() }
      });
      const data = await res.json();
      if (data.success) {
        alert('Renderizado: ' + data.path);
        window.location.reload();
      } else {
        alert('Error renderizando: ' + (data.error || 'desconocido'));
      }
    } catch (e) {
      alert('Error de red renderizando');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Renderizar'; }
    }
  };

  document.getElementById('comp-base').addEventListener('input', renderPreview);
  document.getElementById('comp-width').addEventListener('input', renderPreview);
  document.getElementById('comp-height').addEventListener('input', renderPreview);
  /* Action buttons previously wired with inline onclick. */
  document.getElementById('save-composition-btn').addEventListener('click', window.saveComposition);
  const renderBtn = document.getElementById('render-composition-btn');
  if (renderBtn) renderBtn.addEventListener('click', window.renderComposition);
  document.getElementById('add-text-layer-btn').addEventListener('click', window.addTextLayer);
  document.getElementById('add-image-layer-btn').addEventListener('click', window.addImageLayer);
  document.getElementById('add-shape-layer-btn').addEventListener('click', window.addShapeLayer);
  renderLayerForm();
  renderPreview();
})();
