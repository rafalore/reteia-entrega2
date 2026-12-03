import type { CapacitorConfig } from '@capacitor/cli';

// Read environment variables directly. When running through the Capacitor CLI,
// source the panel's .env file first or export the variables in your shell.
const appId = process.env.CAPACITOR_APP_ID || 'com.reteia.panel';
const appName = process.env.CAPACITOR_APP_NAME || 'Reteia';
const panelUrl = process.env.PANEL_URL || 'http://localhost:4322';

const isCleartext = panelUrl.startsWith('http://');

// Extract the host (hostname:port) from PANEL_URL for allowNavigation.
// Capacitor expects host patterns here, not full URLs.
const panelHost = (() => {
  try {
    return new URL(panelUrl).host;
  } catch {
    return panelUrl.replace(/^https?:\/\//, '').split('/')[0];
  }
})();

const config: CapacitorConfig = {
  appId,
  appName,
  webDir: 'dist',
  server: {
    url: panelUrl,
    cleartext: isCleartext,
    allowNavigation: [panelHost],
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2000,
      backgroundColor: '#F8FAFC',
      androidSplashResourceName: 'splash',
      androidScaleType: 'FIT_XY',
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#7C3AED',
    },
  },
};

export default config;
