/*
 * config.ts - Centralised environment and database-driven configuration.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: db.ts, crypto.ts, logger.ts.
 * License: see the LICENSE file at the project root.
 */
import dotenv from 'dotenv';
import { resolve } from 'path';
import { logger } from './logger';
import { decryptSecret } from './crypto';

dotenv.config({ path: resolve(import.meta.dir, '../.env') });

/**
 * @summary Throw if a required environment variable is missing.
 *
 * Used at startup for values that the panel cannot safely default.
 *
 * @param key - Name of the environment variable to read.
 * @returns The non-empty variable value.
 * @throws {Error} When the variable is missing or empty.
 */
function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

// Base directory for the public site; defaults to the parent of the panel src folder.
const siteRoot = resolve(import.meta.dir, '../', process.env.SITE_ROOT || '../');

/**
 * @summary Resolve the SQLite database path, with a defensive test-process guard.
 *
 * When `DATABASE_PATH` is set, its value is used verbatim (this is how the test
 * suite and intentional maintenance scripts point at a specific database).
 * When it is NOT set, the default is the production database — unless the
 * current process looks like a test (`NODE_ENV=test`, `bun test`, or a
 * `*.test.ts` / `*-test-*.ts` entrypoint), in which case we refuse to touch
 * production and redirect to a throwaway per-process file, logging loudly.
 * The guard never throws: the real service (`bun src/index.ts`) and prod
 * maintenance scripts do not match the test heuristic and keep using prod.
 *
 * @returns Absolute path to the database file for this process.
 */
function resolveDatabasePath(): string {
  if (process.env.DATABASE_PATH) {
    return resolve(process.env.DATABASE_PATH);
  }
  const prodPath = resolve(import.meta.dir, '../database/panel.db');
  const argvStr = process.argv.join(' ');
  const looksLikeTest =
    process.env.NODE_ENV === 'test' ||
    /\.test\.ts\b/.test(argvStr) ||
    /(^|[\/\s-])test([\/\s.-]|$)/.test(argvStr);
  if (looksLikeTest) {
    const fallback = resolve(
      import.meta.dir,
      `../database/panel-test-unguarded-${process.pid}.db`,
    );
    logger.warn(
      `[config] Test-like process (argv="${argvStr}") reached for the database ` +
        `without DATABASE_PATH; refusing to use the production DB at ${prodPath}. ` +
        `Writes are redirected to ${fallback}. Set DATABASE_PATH explicitly to override.`,
    );
    return fallback;
  }
  return prodPath;
}

/**
 * @summary Central runtime configuration object.
 *
 * Populated from environment variables on first import. Mutable sections are
 * later overwritten by {@link reloadConfigFromDb} and
 * {@link reloadServerSettingsFromDb} so operators can change settings from the
 * UI without restarting the server.
 */
export const config = {
  port: parseInt(process.env.PORT || '4322', 10),
  hostname: process.env.HOST || '127.0.0.1',
  nodeEnv: process.env.NODE_ENV || 'development',
  panelUrl: process.env.PANEL_URL || 'http://localhost:4322',
  siteRoot,
  databasePath: resolveDatabasePath(),
  sessionSecret: requireEnv('SESSION_SECRET'),
  encryptionKey: process.env.PANEL_ENCRYPTION_KEY || '',
  _dbReloaded: false,
  ollama: {
    url: process.env.OLLAMA_URL || 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL || 'comway-default',
    apiKey: process.env.OLLAMA_API_KEY || '',
    embedModel: process.env.OLLAMA_EMBED_MODEL || 'bge-m3',
  },
  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-exp:free',
  },
  // Groq Cloud (OpenAI-compatible, plan gratuito con límites). La API key acá
  // actúa de fallback cuando una config groq de llm_configs no trae clave propia.
  groq: {
    apiKey: process.env.GROQ_API_KEY || '',
    model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  },
  imageGeneration: {
    provider: (process.env.IMAGE_PROVIDER || 'pollinations') as 'pollinations' | 'openai' | 'stability' | 'flux' | 'local',
    apiKey: process.env.IMAGE_API_KEY || '',
    endpoint: process.env.IMAGE_ENDPOINT || '',
    model: process.env.IMAGE_MODEL || '',
    size: process.env.IMAGE_SIZE || '1024x1024',
    steps: parseInt(process.env.IMAGE_STEPS || '30', 10),
    brandingEnabled: String(process.env.IMAGE_BRANDING_ENABLED || 'true').toLowerCase() === 'true',
    brandingLogo: process.env.IMAGE_BRANDING_LOGO || '',
    brandingSlogan: process.env.IMAGE_BRANDING_SLOGAN || '',
    brandingCompanyData: process.env.IMAGE_BRANDING_COMPANY_DATA || '',
    brandingPosition: (process.env.IMAGE_BRANDING_POSITION || 'bottom-left') as 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right',
    brandingOverlayOpacity: parseFloat(process.env.IMAGE_BRANDING_OVERLAY_OPACITY || '0.72'),
    brandingTextColor: process.env.IMAGE_BRANDING_TEXT_COLOR || '#f8fafc',
    brandingAccentColor: process.env.IMAGE_BRANDING_ACCENT_COLOR || '#00f0ff',
  },
  videoGeneration: {
    provider: (process.env.VIDEO_PROVIDER || 'replicate') as 'replicate' | 'comfyui' | 'fal' | 'runway',
    apiKey: process.env.VIDEO_API_KEY || '',
    endpoint: process.env.VIDEO_ENDPOINT || '',
    model: process.env.VIDEO_MODEL || '',
  },
  linkedin: {
    personal: {
      clientId: process.env.LINKEDIN_CLIENT_ID || '',
      clientSecret: process.env.LINKEDIN_CLIENT_SECRET || '',
      redirectUri: process.env.LINKEDIN_REDIRECT_URI || 'http://localhost:4322/admin/linkedin/callback',
    },
    page: {
      clientId: process.env.LINKEDIN_PAGE_CLIENT_ID || '',
      clientSecret: process.env.LINKEDIN_PAGE_CLIENT_SECRET || '',
      redirectUri: process.env.LINKEDIN_PAGE_REDIRECT_URI || 'http://localhost:4322/admin/linkedin/page-callback',
    },
    community: {
      clientId: process.env.LINKEDIN_COMMUNITY_CLIENT_ID || '',
      clientSecret: process.env.LINKEDIN_COMMUNITY_CLIENT_SECRET || '',
      redirectUri: process.env.LINKEDIN_COMMUNITY_REDIRECT_URI || 'http://localhost:4322/admin/linkedin/community-callback',
    },
  },
  twitter: {
    clientId: process.env.TWITTER_CLIENT_ID || '',
    clientSecret: process.env.TWITTER_CLIENT_SECRET || '',
    redirectUri: process.env.TWITTER_REDIRECT_URI || 'http://localhost:4322/admin/twitter/callback',
    bearerToken: process.env.TWITTER_BEARER_TOKEN || '',
  },
  facebook: {
    appId: process.env.FACEBOOK_APP_ID || '',
    appSecret: process.env.FACEBOOK_APP_SECRET || '',
    redirectUri: process.env.FACEBOOK_REDIRECT_URI || 'http://localhost:4322/admin/facebook/callback',
    scope: process.env.FACEBOOK_SCOPE || 'pages_manage_posts,pages_read_engagement,pages_show_list,instagram_basic,instagram_content_publish',
  },
  instagram: {
    appId: process.env.INSTAGRAM_APP_ID || '',
    appSecret: process.env.INSTAGRAM_APP_SECRET || '',
    redirectUri: process.env.INSTAGRAM_REDIRECT_URI || 'http://localhost:4322/admin/instagram/callback',
    scope: process.env.INSTAGRAM_SCOPE || 'instagram_basic,instagram_content_publish,pages_show_list',
  },
  // CW-124: Instagram API con Instagram Login (flujo alternativo a Facebook Login).
  instagramLogin: {
    appId: process.env.INSTAGRAM_LOGIN_APP_ID || '',
    appSecret: process.env.INSTAGRAM_LOGIN_APP_SECRET || '',
    redirectUri: process.env.INSTAGRAM_LOGIN_REDIRECT_URI || 'http://localhost:4322/admin/instagram/login-callback',
    scope: process.env.INSTAGRAM_LOGIN_SCOPE || 'instagram_business_basic,instagram_business_content_publish',
  },
  bluesky: {
    service: process.env.BLUESKY_SERVICE || 'https://bsky.social',
  },
  telegram: {
    // CW-112: secret token that protects POST /webhooks/telegram (Telegram sends
    // it back as the X-Telegram-Bot-Api-Secret-Token header when setWebhook uses secret_token).
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || '',
  },
  tiktok: {
    clientKey: process.env.TIKTOK_CLIENT_KEY || '',
    clientSecret: process.env.TIKTOK_CLIENT_SECRET || '',
    redirectUri: process.env.TIKTOK_REDIRECT_URI || 'http://localhost:4322/admin/tiktok/callback',
    scope: process.env.TIKTOK_SCOPE || 'user.info.basic,video.list,video.publish',
  },
  tiktokShop: {
    appKey: process.env.TIKTOK_SHOP_APP_KEY || '',
    appSecret: process.env.TIKTOK_SHOP_APP_SECRET || '',
  },
  pinterest: {
    appId: process.env.PINTEREST_APP_ID || '',
    appSecret: process.env.PINTEREST_APP_SECRET || '',
    redirectUri: process.env.PINTEREST_REDIRECT_URI || 'http://localhost:4322/admin/pinterest/callback',
    scope: process.env.PINTEREST_SCOPE || 'pins:read,pins:write,boards:read,boards:write',
  },
  googleBusiness: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:4322/admin/google-business/callback',
    scope: process.env.GOOGLE_BUSINESS_SCOPE || 'https://www.googleapis.com/auth/business.manage',
  },
  youtube: {
    clientId: process.env.YOUTUBE_CLIENT_ID || '',
    clientSecret: process.env.YOUTUBE_CLIENT_SECRET || '',
    redirectUri: process.env.YOUTUBE_REDIRECT_URI || 'http://localhost:4322/admin/youtube/callback',
    scope: process.env.YOUTUBE_SCOPE || 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube',
    // Tope diario de unidades de cuota de YouTube Data API (videos.insert = 1600).
    // El tracker avisa al 80% y bloquea subidas cuando no alcanza para un insert.
    dailyQuotaLimit: Math.max(0, parseInt(process.env.YOUTUBE_DAILY_QUOTA_LIMIT || '10000', 10) || 10000),
  },
  threads: {
    clientId: process.env.THREADS_CLIENT_ID || '',
    clientSecret: process.env.THREADS_CLIENT_SECRET || '',
    redirectUri: process.env.THREADS_REDIRECT_URI || 'http://localhost:4322/admin/threads/callback',
    scope: process.env.THREADS_SCOPE || 'threads_basic,threads_content_publish',
  },
  mastodon: {
    enabled: String(process.env.MASTODON_ENABLED || 'false').toLowerCase() === 'true',
    clientName: process.env.MASTODON_CLIENT_NAME || 'Reteia Panel',
    redirectUri: process.env.MASTODON_REDIRECT_URI || 'http://localhost:4322/admin/mastodon/callback',
    defaultInstance: process.env.MASTODON_DEFAULT_INSTANCE || 'https://mastodon.social',
    scope: process.env.MASTODON_SCOPE || 'read write',
  },
  reddit: {
    enabled: String(process.env.REDDIT_ENABLED || 'false').toLowerCase() === 'true',
    clientId: process.env.REDDIT_CLIENT_ID || '',
    redirectUri: process.env.REDDIT_REDIRECT_URI || 'http://localhost:4322/admin/reddit/callback',
    scope: process.env.REDDIT_SCOPE || 'identity submit read',
    userAgent: process.env.REDDIT_USER_AGENT || 'ReteiaPanel/1.0 (by /u/reteia)',
  },
  twitch: {
    clientId: process.env.TWITCH_CLIENT_ID || '',
    clientSecret: process.env.TWITCH_CLIENT_SECRET || '',
    redirectUri: process.env.TWITCH_REDIRECT_URI || 'http://localhost:4322/admin/twitch/callback',
    scope: process.env.TWITCH_SCOPE || 'user:read:email channel:manage:clips chat:read chat:edit moderator:read:chatters',
    botLogin: process.env.TWITCH_BOT_LOGIN || '',
  },
  whatsapp: {
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '',
    webhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '',
    webhookSecret: process.env.WHATSAPP_WEBHOOK_SECRET || '',
  },
  notifications: {
    slackWebhook: process.env.SLACK_WEBHOOK_URL || '',
    envialoSimpleApiKey: process.env.ENVIALOSIMPLE_API_KEY || '',
    emailTo: process.env.NOTIFICATION_EMAIL_TO || '',
    emailFrom: process.env.NOTIFICATION_EMAIL_FROM || '',
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    smtpSecure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
  },
  // Lista de proxies de confianza (IPs o CIDR IPv4) para parsear X-Forwarded-For de forma segura.
  trustedProxies: (process.env.TRUSTED_PROXIES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // Token interno para proteger el endpoint POST /admin/health-cooldown.
  watchdogToken: process.env.WATCHDOG_TOKEN || '',
  mcp: {
    enabled: String(process.env.MCP_SERVER_ENABLED || 'false').toLowerCase() === 'true',
    apiKey: process.env.MCP_API_KEY || '',
    // Scope de tenant para el servidor MCP (server-to-server, S4): si se define,
    // las tools accounts.* filtran fail-closed por este tenant. Vacío = owner legacy.
    tenantId: process.env.MCP_TENANT_ID || '',
    // Parse the allowed MCP tool list from env, falling back to a safe default set.
    allowedTools: (() => {
      const defaultTools = ['get_publication_status', 'get_recent_analytics', 'get_deploy_status', 'get_content_inventory'];
      try {
        const raw = process.env.MCP_ALLOWED_TOOLS;
        if (!raw) return defaultTools;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.every((t: unknown) => typeof t === 'string')) return parsed as string[];
        return defaultTools;
      } catch {
        return defaultTools;
      }
    })(),
  },
  socialBridge: {
    enabled: String(process.env.SOCIAL_BRIDGE_ENABLED || 'false').toLowerCase() === 'true',
    webhookSecret: process.env.RETEIA_WEBHOOK_SECRET || '',
  },
  brand: {
    companyName: process.env.BRAND_COMPANY_NAME || '',
    slogan: process.env.BRAND_SLOGAN || '',
    companyData: process.env.BRAND_COMPANY_DATA || '',
    logoPath: process.env.BRAND_LOGO_PATH || '',
    faviconPath: process.env.BRAND_FAVICON_PATH || '',
    primaryColor: process.env.BRAND_PRIMARY_COLOR || '',
    secondaryColor: process.env.BRAND_SECONDARY_COLOR || '',
    accentColor: process.env.BRAND_ACCENT_COLOR || '',
    textColor: process.env.BRAND_TEXT_COLOR || '',
    mutedColor: process.env.BRAND_MUTED_COLOR || '',
    panelTitle: process.env.BRAND_PANEL_TITLE || '',
    emailFromName: process.env.BRAND_EMAIL_FROM_NAME || '',
    defaultBlogAuthor: process.env.BRAND_DEFAULT_BLOG_AUTHOR || '',
    websiteUrl: process.env.BRAND_WEBSITE_URL || '',
    websiteName: process.env.BRAND_WEBSITE_NAME || '',
    pwaThemeColor: process.env.BRAND_PWA_THEME_COLOR || '',
    pwaBackgroundColor: process.env.BRAND_PWA_BACKGROUND_COLOR || '',
  },
  mediaUpload: {
    maxSizeBytes: parseInt(process.env.MEDIA_UPLOAD_MAX_SIZE_MB || '50', 10) * 1024 * 1024,
    allowedMimeTypes: (process.env.MEDIA_UPLOAD_ALLOWED_TYPES || 'image/*,video/*').split(',').map(s => s.trim()).filter(Boolean),
    allowedExtensions: (process.env.MEDIA_UPLOAD_ALLOWED_EXTENSIONS || 'jpg,jpeg,png,webp,gif,mp4,webm,mov').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
  },
  ads: {
    // Tope de tamaño para subidas de video a Meta (Marketing API /advideos),
    // en megabytes. La subida resumible supera el limite de 100MB de la API
    // para multipart, asi que el techo queda en 500MB por chunk manejable.
    videoMaxMb: Math.min(500, Math.max(1, parseInt(process.env.PANEL_ADS_VIDEO_MAX_MB || '100', 10) || 100)),
  },
  deploy: {
    sshKey: process.env.DEPLOY_SSH_KEY || '',
    sshHost: process.env.DEPLOY_SSH_HOST || '',
    sshUser: process.env.DEPLOY_SSH_USER || '',
    sshOptsExtra: process.env.DEPLOY_SSH_OPTS_EXTRA || '',
    sourceDir: process.env.DEPLOY_SOURCE_DIR
      ? resolve(import.meta.dir, '../', process.env.DEPLOY_SOURCE_DIR)
      : siteRoot,
    // Parse DEPLOY_TARGETS JSON array; malformed values are logged and ignored.
    targets: (() => {
      try {
        const raw = process.env.DEPLOY_TARGETS;
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.map((t: any) => ({
          name: String(t.name || ''),
          source: String(t.source || ''),
          remotePath: String(t.remotePath || ''),
          verifyUrl: String(t.verifyUrl || ''),
        }));
      } catch {
        logger.warn('[config] DEPLOY_TARGETS no es un JSON array válido');
        return [];
      }
    })(),
  },
  server: {
    releaseServerUrl: process.env.RELEASE_SERVER_URL || '',
    updatePublicKey: process.env.UPDATE_PUBLIC_KEY || '',
    updateChannel: (process.env.UPDATE_CHANNEL || 'stable') as 'stable' | 'beta' | 'edge',
  },
};

/**
 * @summary Reload editable app settings from the database into the config object.
 *
 * Reads the app_settings table and overwrites panelUrl, siteRoot, Ollama,
 * notification, MCP and social bridge configuration. Must be called after the
 * database has been initialised.
 *
 * @returns Nothing.
 * @example
 * reloadConfigFromDb();
 * console.log(config.panelUrl);
 */
export function reloadConfigFromDb() {
  try {
    const { getAppSetting } = require('./db');
    const panelUrl = getAppSetting('panel_url');
    if (panelUrl) config.panelUrl = panelUrl;
    const siteRoot = getAppSetting('site_root');
    if (siteRoot) config.siteRoot = resolve(import.meta.dir, '../', siteRoot);
    const ollamaUrl = getAppSetting('ollama_url');
    if (ollamaUrl) config.ollama.url = ollamaUrl;
    const ollamaModel = getAppSetting('ollama_model');
    if (ollamaModel) config.ollama.model = ollamaModel;
    const ollamaApiKey = getAppSetting('ollama_api_key');
    if (ollamaApiKey !== undefined) config.ollama.apiKey = decryptSecret(ollamaApiKey) || ollamaApiKey;
    const ollamaEmbedModel = getAppSetting('ollama_embed_model');
    if (ollamaEmbedModel) config.ollama.embedModel = ollamaEmbedModel;
    const slackWebhook = getAppSetting('slack_webhook_url');
    if (slackWebhook !== undefined) {
      config.notifications.slackWebhook = decryptSecret(slackWebhook) || slackWebhook;
    }
    const emailTo = getAppSetting('notification_email_to');
    if (emailTo !== undefined) config.notifications.emailTo = emailTo;
    const emailFrom = getAppSetting('notification_email_from');
    if (emailFrom !== undefined) config.notifications.emailFrom = emailFrom;
    // MCP server settings
    // Hardening (cw-95): si MCP_SERVER_ENABLED está definido explícitamente en el
    // entorno actúa como kill-switch del perímetro MCP y gana sobre app_settings
    // (DB). Solo la DB puede modificar el toggle cuando el env var NO está
    // definido. Evita que un write a app_settings apague el perímetro por debajo
    // del operador de infraestructura.
    const mcpEnabled = getAppSetting('mcp_server_enabled');
    if (mcpEnabled !== undefined && process.env.MCP_SERVER_ENABLED === undefined) {
      config.mcp.enabled = mcpEnabled === 'true' || mcpEnabled === '1';
    }
    const mcpApiKey = getAppSetting('mcp_api_key');
    if (mcpApiKey !== undefined) {
      config.mcp.apiKey = decryptSecret(mcpApiKey) || '';
    }
    const mcpAllowedTools = getAppSetting('mcp_allowed_tools');
    if (mcpAllowedTools !== undefined) {
      const defaultTools = ['get_publication_status', 'get_recent_analytics', 'get_deploy_status', 'get_content_inventory'];
      try {
        const parsed = JSON.parse(mcpAllowedTools);
        if (Array.isArray(parsed) && parsed.every((t: unknown) => typeof t === 'string')) {
          config.mcp.allowedTools = parsed as string[];
        } else {
          config.mcp.allowedTools = defaultTools;
        }
      } catch {
        config.mcp.allowedTools = defaultTools;
      }
    }
    // Social bridge settings
    const socialBridgeEnabled = getAppSetting('social_bridge_enabled');
    if (socialBridgeEnabled !== undefined) {
      config.socialBridge.enabled = socialBridgeEnabled === 'true' || socialBridgeEnabled === '1';
    }
    const reteiaWebhookSecret = getAppSetting('reteia_webhook_secret');
    if (reteiaWebhookSecret !== undefined) {
      config.socialBridge.webhookSecret = decryptSecret(reteiaWebhookSecret) || '';
    }
    reloadServerSettingsFromDb();
    config._dbReloaded = true;
  } catch (err: any) {
    logger.warn('[config] No se pudieron cargar app_settings:', err.message);
  }
}

/**
 * @summary Reload server-side release/update settings from the database.
 *
 * Allows the release server and update channel to be changed from the UI.
 * Secrets are decrypted with the configured encryption key.
 *
 * @returns Nothing.
 * @example
 * reloadServerSettingsFromDb();
 */
export function reloadServerSettingsFromDb() {
  try {
    const { getAppSetting } = require('./db');
    const releaseServerUrl = getAppSetting('release_server_url');
    if (releaseServerUrl !== undefined) config.server.releaseServerUrl = releaseServerUrl;
    const updatePublicKey = getAppSetting('update_public_key');
    if (updatePublicKey !== undefined) config.server.updatePublicKey = decryptSecret(updatePublicKey) || '';
    const updateChannel = getAppSetting('update_channel');
    if (updateChannel !== undefined) {
      config.server.updateChannel = (['stable', 'beta', 'edge'].includes(updateChannel)
        ? updateChannel
        : 'stable') as 'stable' | 'beta' | 'edge';
    }
  } catch (err: any) {
    logger.warn('[config] No se pudieron cargar server settings desde app_settings:', err.message);
  }
}
