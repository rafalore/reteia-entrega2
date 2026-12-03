/*
 * brand.ts - Brand settings cache and resolution helpers.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: config.ts, db.ts.
 * License: see the LICENSE file at the project root.
 */
import { config } from './config';
import { getAllBrandSettings, setBrandSetting as dbSetBrandSetting, ensureDefaultBrandSettings as dbEnsureDefaults } from './db';

/**
 * @summary Brand settings shape used throughout the panel UI and image generation.
 *
 * Values are resolved from the database first, then environment variables,
 * then the hard-coded defaults in this file.
 */
export interface BrandSettings {
  company_name: string;
  slogan: string;
  company_data: string;
  logo_path: string;
  favicon_path: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  text_color: string;
  muted_color: string;
  panel_title: string;
  email_from_name: string;
  default_blog_author: string;
  website_url: string;
  website_name: string;
  pwa_theme_color: string;
  pwa_background_color: string;
}

const DEFAULTS: BrandSettings = {
  company_name: 'Mi Empresa',
  slogan: 'Tu slogan corporativo',
  company_data: 'Mi Empresa · Sector · www.ejemplo.com',
  logo_path: 'public/brand/logo-blanco.webp',
  favicon_path: '/static/favicon.svg',
  primary_color: '#00081A',
  secondary_color: '#00152B',
  accent_color: '#00f0ff',
  text_color: '#f8fafc',
  muted_color: '#94a3b8',
  panel_title: 'Panel IA',
  email_from_name: 'Panel IA',
  default_blog_author: 'Equipo Editorial',
  website_url: 'https://www.ejemplo.com',
  website_name: 'Mi Empresa',
  pwa_theme_color: '',
  pwa_background_color: '',
};

const ENV_FALLBACKS: Record<keyof BrandSettings, string> = {
  company_name: config.brand.companyName,
  slogan: config.brand.slogan,
  company_data: config.brand.companyData,
  logo_path: config.brand.logoPath,
  favicon_path: config.brand.faviconPath,
  primary_color: config.brand.primaryColor,
  secondary_color: config.brand.secondaryColor,
  accent_color: config.brand.accentColor,
  text_color: config.brand.textColor,
  muted_color: config.brand.mutedColor,
  panel_title: config.brand.panelTitle,
  email_from_name: config.brand.emailFromName,
  default_blog_author: config.brand.defaultBlogAuthor,
  website_url: config.brand.websiteUrl,
  website_name: config.brand.websiteName,
  pwa_theme_color: config.brand.pwaThemeColor || config.brand.accentColor,
  pwa_background_color: config.brand.pwaBackgroundColor || config.brand.secondaryColor,
};

const COLOR_KEYS: Array<keyof BrandSettings> = [
  'primary_color',
  'secondary_color',
  'accent_color',
  'text_color',
  'muted_color',
];

// Colour validation regexes: support shorthand/full hex, rgb/rgba and hsl/hsla.
const HEX_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGBA_REGEX = /^rgba?\(\s*(\d{1,3}%?|\d+(\.\d+)?%?)\s*([, ]\s*(\d{1,3}%?|\d+(\.\d+)?%?)\s*){2}(?:[,/]\s*(0|1|0?\.\d+|100%|\d+%))?\s*\)$/;
const HSLA_REGEX = /^hsla?\(\s*(\d+(\.\d+)?)(deg|grad|rad|turn)?\s*([, ]\s*(\d{1,3}%)\s*){2}(?:[,/]\s*(0|1|0?\.\d+|100%|\d+%))?\s*\)$/;

function isValidColor(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (HEX_REGEX.test(trimmed)) return true;
  if (RGBA_REGEX.test(trimmed)) return true;
  if (HSLA_REGEX.test(trimmed)) return true;
  return false;
}

let brandCache: BrandSettings | null = null;

function resolveValue(key: keyof BrandSettings, dbValue: string | undefined): string {
  // Resolution order: database value -> environment fallback -> hard-coded default.
  const raw = dbValue && dbValue.trim().length > 0
    ? dbValue
    : (ENV_FALLBACKS[key] && ENV_FALLBACKS[key].trim().length > 0 ? ENV_FALLBACKS[key] : DEFAULTS[key]);

  // Colour fields must be syntactically valid; otherwise fall back to the default.
  if (COLOR_KEYS.includes(key) && !isValidColor(raw)) {
    return DEFAULTS[key];
  }

  return raw;
}

/**
 * @summary Load brand settings from the database into the in-memory cache.
 *
 * Falls back to environment variables and then to hard-coded defaults when a
 * setting is not present in the database. Color fields are validated and
 * reverted to defaults if malformed.
 *
 * @returns The resolved brand settings object.
 * @example
 * const brand = loadBrandCache();
 * console.log(brand.company_name, brand.primary_color);
 */
export function loadBrandCache(): BrandSettings {
  if (brandCache) return brandCache;

  const dbValues: Partial<Record<keyof BrandSettings, string>> = {};
  try {
    const rows = getAllBrandSettings();
    for (const row of rows) {
      if (row.key in DEFAULTS) {
        dbValues[row.key as keyof BrandSettings] = row.value;
      }
    }
  } catch (e) {
    // Si la tabla aún no existe (por ejemplo, durante tests sin migrar), usar defaults/env.
  }

  brandCache = {} as BrandSettings;
  for (const key of Object.keys(DEFAULTS) as Array<keyof BrandSettings>) {
    brandCache[key] = resolveValue(key, dbValues[key]);
  }

  return brandCache;
}

/**
 * @summary Return the currently cached brand settings.
 *
 * This is the main accessor used by route handlers and UI components.
 *
 * @returns The resolved brand settings object.
 * @example
 * const brand = getBrand();
 * const title = brand.panel_title;
 */
export function getBrand(): BrandSettings {
  return loadBrandCache();
}

/**
 * @summary Return the effective brand settings (cached).
 *
 * Alias for {@link getBrand}; kept for backward compatibility with existing
 * callers that expect the "effective" resolution semantics.
 *
 * @returns The resolved brand settings object.
 */
export function getEffectiveBrand(): BrandSettings {
  return loadBrandCache();
}

/**
 * @summary Invalidate the in-memory brand settings cache.
 *
 * Call this after any write to the brand settings table so the next read
 * re-resolves values from the database.
 *
 * @returns Nothing.
 */
export function invalidateBrandCache() {
  brandCache = null;
}

/**
 * @summary Persist a single brand setting and refresh the cache.
 *
 * @param key - Brand setting key (must exist in BrandSettings).
 * @param value - New value for the setting.
 * @returns Nothing.
 * @throws {Error} When the database write fails.
 * @example
 * setBrandSetting('company_name', 'Reteia SRL');
 */
export function setBrandSetting(key: keyof BrandSettings, value: string) {
  dbSetBrandSetting(key, value);
  invalidateBrandCache();
  loadBrandCache();
}

/**
 * @summary Ensure default brand settings exist in the database.
 *
 * Useful during first-run setup or migrations; missing rows are created with
 * default values without overwriting existing entries.
 *
 * @returns Nothing.
 */
export function ensureDefaultBrandSettings() {
  dbEnsureDefaults();
  invalidateBrandCache();
  loadBrandCache();
}

function hexToRgba(hex: string, alpha: number): string {
  // Expand shorthand hex (#rgb) to full form (#rrggbb) before parsing channels.
  const sanitized = hex.replace('#', '');
  const full = sanitized.length === 3
    ? sanitized.split('').map(c => c + c).join('')
    : sanitized;
  if (full.length !== 6) return `rgba(0,240,255,${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * @summary Return a palette object derived from the brand colours.
 *
 * Converts the accent colour into translucent variants for borders and soft
 * backgrounds used by dashboard components.
 *
 * @returns Object mapping semantic colour names to CSS colour values.
 * @example
 * const colors = getBrandColors();
 * ctx.fillStyle = colors.cyan;
 */
export function getBrandColors() {
  const brand = getBrand();
  return {
    bg: brand.primary_color,
    bg2: brand.secondary_color,
    card: 'rgba(30,41,59,0.72)',
    border: hexToRgba(brand.accent_color, 0.18),
    cyan: brand.accent_color,
    cyanSoft: hexToRgba(brand.accent_color, 0.12),
    text: brand.text_color,
    muted: brand.muted_color,
    danger: '#ef4444',
    success: '#22c55e',
    warning: '#f59e0b',
  };
}

/**
 * @summary Replace {{key}} placeholders in a string with brand values.
 *
 * Supported keys are the properties of {@link BrandSettings}. Unknown keys are
 * left untouched so callers can spot missing values.
 *
 * @param text - Template string containing {{key}} placeholders.
 * @param brand - Optional brand settings override; uses cache if omitted.
 * @returns Rendered string with placeholders replaced.
 * @example
 * const subject = renderBrandTemplate('Bienvenido a {{company_name}}', getBrand());
 */
export function renderBrandTemplate(text: string, brand?: BrandSettings): string {
  const b = brand || getBrand();
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => (b as any)[key] ?? `{{${key}}}`);
}

/**
 * @summary Return a brand-aware description suitable for image generation prompts.
 *
 * Encodes the company name, sector and visual identity into a short paragraph
 * that can be appended to image generation prompts.
 *
 * @returns Brand-aware prompt fragment.
 * @example
 * const prompt = `Create a hero image for ${getBrandForImagePrompt()}`;
 */
export function getBrandForImagePrompt(): string {
  const brand = getBrand();
  return `${brand.company_name}, empresa de tecnología e ingeniería. Identidad visual: fondo oscuro ${brand.primary_color}, acento ${brand.accent_color}.`;
}
