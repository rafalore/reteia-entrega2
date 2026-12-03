// Background service worker for the Reteia browser extension.

importScripts('shared.js');

const CONTEXT_MENU_ID = 'reteia-quick-post';

/**
 * Create the context menu item on installation.
 */
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: CONTEXT_MENU_ID,
    title: 'Crear post rápido en Reteia',
    contexts: ['page', 'selection', 'image', 'link'],
  });
});

/**
 * Open the popup with a clipping payload.
 * @param {{ pageUrl: string; title: string; selectedText: string; imageUrl: string | null }} clip
 */
async function openPopupWithClip(clip) {
  // Store the clip temporarily so the popup can read it on open.
  await setStoredValue('reteia_pending_clip', JSON.stringify(clip));
  chrome.action.openPopup?.().catch(() => {
    // Fallback for browsers where openPopup is not available.
  });
}

/**
 * Clip the active tab and forward the result to the popup.
 */
async function clipActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { action: 'clipPage' });
    if (response?.success) {
      await openPopupWithClip(response.clip);
    }
  } catch {
    // Content script may not be injected; retry with scripting API.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
    const response = await chrome.tabs.sendMessage(tab.id, { action: 'clipPage' });
    if (response?.success) {
      await openPopupWithClip(response.clip);
    }
  }
}

chrome.action.onClicked.addListener(clipActiveTab);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;

  const pageUrl = info.linkUrl || info.pageUrl || (tab ? tab.url : '');
  const title = tab?.title || '';
  const selectedText = info.selectionText || '';
  const imageUrl = info.srcUrl || '';

  const clip = {
    pageUrl,
    title: title.slice(0, 300),
    selectedText: selectedText.slice(0, 2000),
    imageUrl,
  };

  await openPopupWithClip(clip);
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'clipActiveTab') {
    clipActiveTab()
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
  return false;
});
