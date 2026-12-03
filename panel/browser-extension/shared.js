// Shared constants and helpers for the Reteia browser extension.

const DEFAULT_PANEL_URL = 'http://localhost:4322';
const API_KEY_STORAGE_KEY = 'reteia_api_key';
const PANEL_URL_STORAGE_KEY = 'reteia_panel_url';

/**
 * Read a value from chrome.storage.local.
 * @param {string} key
 * @returns {Promise<string | undefined>}
 */
function getStoredValue(key) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage) {
      resolve(localStorage.getItem(key) || undefined);
      return;
    }
    chrome.storage.local.get([key], (result) => {
      resolve(result[key]);
    });
  });
}

/**
 * Write a value to chrome.storage.local.
 * @param {string} key
 * @param {string} value
 * @returns {Promise<void>}
 */
function setStoredValue(key, value) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage) {
      localStorage.setItem(key, value);
      resolve();
      return;
    }
    chrome.storage.local.set({ [key]: value }, resolve);
  });
}

async function getPanelUrl() {
  return (await getStoredValue(PANEL_URL_STORAGE_KEY)) || DEFAULT_PANEL_URL;
}

async function getApiKey() {
  return (await getStoredValue(API_KEY_STORAGE_KEY)) || '';
}

function setPanelUrl(url) {
  return setStoredValue(PANEL_URL_STORAGE_KEY, url.replace(/\/$/, ''));
}

function setApiKey(key) {
  return setStoredValue(API_KEY_STORAGE_KEY, key);
}

/**
 * Build a full URL from a panel base URL and a path.
 * @param {string} base
 * @param {string} path
 */
function buildUrl(base, path) {
  return `${base.replace(/\/$/, '')}${path}`;
}

/**
 * Extract the dominant image from a page clipping result.
 * Prefers the page's Open Graph / Twitter image, falls back to the largest visible image.
 * @param {{ pageUrl: string; title: string; selectedText: string; imageUrl: string | null }} clip
 */
function pickHeroImage(clip) {
  if (clip.imageUrl) return clip.imageUrl;
  return '';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEFAULT_PANEL_URL,
    API_KEY_STORAGE_KEY,
    PANEL_URL_STORAGE_KEY,
    getStoredValue,
    setStoredValue,
    getPanelUrl,
    getApiKey,
    setPanelUrl,
    setApiKey,
    buildUrl,
    pickHeroImage,
  };
}
