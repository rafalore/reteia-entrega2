import { existsSync } from 'fs';
import { resolve } from 'path';
import { config } from './config';
import { getBrand, type BrandSettings } from './brand';
import { getLicenseStatus, hasFeature, type LicenseStatus } from './license';
import { db } from './db';

export interface PwaManifest {
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  display: string;
  background_color: string;
  theme_color: string;
  orientation: string;
  scope: string;
  lang: string;
  icons: PwaIcon[];
}

export interface PwaIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

function publicPathToStatic(path: string): string {
  if (!path) return path;
  if (path.startsWith('public/')) return path.replace(/^public\//, '/static/');
  if (path.startsWith('/public/')) return path.replace(/^\/public\//, '/static/');
  return path;
}

function fileExistsAtPublicPath(publicPath: string): boolean {
  const publicDir = resolve(config.siteRoot, 'public');
  let relative = publicPath;
  if (relative.startsWith('/static/')) relative = relative.replace(/^\/static\//, '');
  else if (relative.startsWith('/')) relative = relative.slice(1);
  const filePath = resolve(publicDir, relative);
  if (!filePath.startsWith(publicDir)) return false;
  return existsSync(filePath);
}

function inferMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  return 'image/png';
}

/**
 * Builds a dynamic PWA manifest from brand settings.
 * Falls back to generic Reteia icons when the brand logo is missing or unreachable.
 */
export function buildManifest(brand?: BrandSettings): PwaManifest {
  const b = brand || getBrand();
  const name = b.panel_title || b.company_name || 'Panel IA';
  const shortName = b.company_name || b.panel_title || 'Panel';
  const themeColor = b.pwa_theme_color || b.accent_color || b.primary_color || '#7C3AED';
  const backgroundColor = b.pwa_background_color || b.secondary_color || '#F8FAFC';

  const logoPath = publicPathToStatic(b.logo_path);
  const faviconPath = publicPathToStatic(b.favicon_path);
  const logoExists = fileExistsAtPublicPath(logoPath);
  const faviconExists = fileExistsAtPublicPath(faviconPath);

  const icons: PwaIcon[] = [];

  if (logoExists) {
    const logoType = inferMimeType(logoPath);
    icons.push(
      { src: logoPath, sizes: '192x192', type: logoType, purpose: 'any' },
      { src: logoPath, sizes: '512x512', type: logoType, purpose: 'any' },
    );
  }

  if (faviconExists && faviconPath !== logoPath) {
    const faviconType = inferMimeType(faviconPath);
    icons.push(
      { src: faviconPath, sizes: '192x192', type: faviconType, purpose: 'maskable' },
      { src: faviconPath, sizes: '512x512', type: faviconType, purpose: 'maskable' },
    );
  }

  // Fallback to generic Reteia icons when no brand assets are available.
  if (icons.length === 0) {
    icons.push(
      { src: '/icons/reteia-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/reteia-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/reteia-maskable-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/reteia-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    );
  }

  return {
    name,
    short_name: shortName,
    description: b.slogan || 'Panel de gestión de redes sociales con IA',
    start_url: '/admin',
    display: 'standalone',
    background_color: backgroundColor,
    theme_color: themeColor,
    orientation: 'portrait-primary',
    scope: '/',
    lang: 'es',
    icons,
  };
}

export interface InstanceInfo {
  panelUrl: string;
  brand: BrandSettings;
  license: {
    valid: boolean;
    status: LicenseStatus['status'];
    tier: string;
    features: string[];
    limits: Record<string, number>;
    expiresAt: number | null;
  };
  usage: {
    socialAccounts: number;
    drafts: number;
    publications: number;
    users: number;
  };
  whiteLabel: boolean;
}

function getUsageSummary(): InstanceInfo['usage'] {
  try {
    const socialAccounts =
      Number((db.prepare('SELECT COUNT(*) as c FROM linkedin_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM twitter_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM facebook_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM instagram_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM bluesky_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM tiktok_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM pinterest_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM youtube_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM threads_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM mastodon_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM google_business_accounts').get() as any)?.c || 0) +
      Number((db.prepare('SELECT COUNT(*) as c FROM whatsapp_accounts').get() as any)?.c || 0);

    const drafts = Number((db.prepare('SELECT COUNT(*) as c FROM drafts').get() as any)?.c || 0);
    const publications = Number((db.prepare('SELECT COUNT(*) as c FROM publications').get() as any)?.c || 0);
    const users = Number((db.prepare('SELECT COUNT(*) as c FROM users').get() as any)?.c || 0);

    return { socialAccounts, drafts, publications, users };
  } catch {
    return { socialAccounts: 0, drafts: 0, publications: 0, users: 0 };
  }
}

/**
 * Returns full instance metadata (panelUrl, license, usage, whiteLabel).
 * NOT safe to expose without authentication: the /api/v1/instance-info route
 * only serves this payload to authenticated users and returns a public
 * brand-identity subset otherwise.
 */
export async function buildInstanceInfo(): Promise<InstanceInfo> {
  const [brand, license] = await Promise.all([getBrand(), getLicenseStatus()]);
  const whiteLabel = await hasFeature('white_label');

  return {
    panelUrl: config.panelUrl,
    brand,
    license: {
      valid: license.valid,
      status: license.status,
      tier: license.tier,
      features: license.features,
      limits: license.limits,
      expiresAt: license.expiresAt,
    },
    usage: getUsageSummary(),
    whiteLabel,
  };
}
