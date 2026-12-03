// Content script: extracts page metadata and selection for the Reteia extension.

(function () {
  'use strict';

  if (window.__reteiaClipperInjected) return;
  window.__reteiaClipperInjected = true;

  function getMeta(name) {
    const el = document.querySelector(`meta[name="${name}"], meta[property="${name}"]`);
    return el ? el.getAttribute('content') || '' : '';
  }

  function getBestImage() {
    const candidates = [
      getMeta('og:image'),
      getMeta('twitter:image'),
      getMeta('twitter:image:src'),
      getMeta('image'),
    ].filter(Boolean);
    if (candidates.length) return candidates[0];

    const images = Array.from(document.images);
    let best = '';
    let bestScore = 0;
    for (const img of images) {
      if (img.width < 120 || img.height < 120) continue;
      const rect = img.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight * 2) continue;
      const area = img.width * img.height;
      // Prefer images closer to the top of the viewport.
      const topBonus = Math.max(0, window.innerHeight - rect.top);
      const score = area + topBonus;
      if (score > bestScore) {
        bestScore = score;
        best = img.src;
      }
    }
    return best;
  }

  function getSelectedText() {
    const selection = window.getSelection();
    return selection ? selection.toString().trim() : '';
  }

  function clipPage() {
    const title = document.title || '';
    const pageUrl = window.location.href;
    const selectedText = getSelectedText();
    const imageUrl = getBestImage();
    const description = getMeta('description') || getMeta('og:description') || '';

    return {
      title: title.slice(0, 300),
      pageUrl,
      selectedText: selectedText.slice(0, 2000),
      imageUrl,
      description: description.slice(0, 500),
    };
  }

  // Listen for requests from the popup or background script.
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'clipPage') {
      try {
        sendResponse({ success: true, clip: clipPage() });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
      return true;
    }
    if (request.action === 'getSelectedText') {
      sendResponse({ success: true, text: getSelectedText() });
      return true;
    }
    return false;
  });
})();
