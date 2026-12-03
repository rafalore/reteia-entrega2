/**
 * @file mailing-ai.ts
 * @brief AI campaign generation engine for Reteia Mailing (CW-190 fase 2a).
 *
 * @description
 * Generates a complete email campaign (subject, preview text and full
 * email-safe HTML) from a free-text brief using the panel's own LLM router,
 * plus hero image generation through the existing image pipeline. The LLM is
 * only asked for structured text (never raw HTML); the final markup is built
 * by {@link buildEmailHtml} with table-based, fully inlined styles following
 * the template conventions already used by the client (600px layout, MSO
 * conditional wrappers, plain-text social links, always-present unsubscribe
 * link, zero inline handlers and zero scripts).
 *
 * Related files:
 *   - `llm.ts`: `generateContent` (master prompt, brand voice, guardrails).
 *   - `image-generation.ts`: `generateImage` / `buildImagePromptFromUserPrompt`.
 *   - `uploads.ts`: upload kinds and helpers (hero images are persisted by the
 *     image pipeline itself under `public/generated`).
 *   - `mailing-templates-store.ts`: local template CRUD that stores the output.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { config } from './config';
import { logger } from './logger';
import { generateContent, type GenerateOptions, type GenerateResult } from './llm';
import {
  buildImagePromptFromUserPrompt,
  generateImage,
  type GenerateImageOptions,
  type GenerateImageResult,
} from './image-generation';

/**
 * @summary Input brief for campaign generation.
 */
export interface CampaignAIBrief {
  /** What to communicate (required, non-empty). */
  brief: string;
  /** Campaign goal, e.g. 'ventas', 'lanzamiento', 'novedad'. */
  goal?: string;
  /** Desired tone, e.g. 'profesional', 'cercano'. */
  tone?: string;
  /** CTA button text (default 'Más información'). */
  ctaLabel?: string;
  /** When provided, it is inserted in the hero section; otherwise the hero renders without an image. */
  heroImageUrl?: string;
  /** Defaults to 'Tu empresa' when no brand is loaded. */
  companyName?: string;
  tagline?: string;
  /** Brand color as hex; defaults to '#1a8cff'. */
  brandColor?: string;
  socialLinks?: { instagram?: string; facebook?: string; linkedin?: string; whatsapp?: string; website?: string };
  /** Defaults to a placeholder when not provided. */
  unsubscribeUrl?: string;
}

/**
 * @summary Output of a full campaign generation.
 */
export interface GeneratedCampaign {
  subject: string;
  previewText: string;
  /** Complete email-safe HTML, ready for createCampaign in EnvíoSimple. */
  html: string;
}

/**
 * @summary Structured sections consumed by {@link buildEmailHtml}.
 * @description Pure data shape: the builder never trusts raw LLM HTML, it
 * only receives text fields that are HTML-escaped at render time.
 */
export interface EmailSections {
  hero?: { title: string; subtitle?: string; imageUrl?: string };
  features?: Array<{ title: string; text: string }>;
  benefits?: string[];
  cta?: { label: string; url: string };
  footer?: {
    companyName: string;
    tagline?: string;
    socialLinks?: { instagram?: string; facebook?: string; linkedin?: string; whatsapp?: string; website?: string };
    unsubscribeUrl?: string;
  };
  /** Extra optional knob (not part of the minimal contract): brand accent color, default '#1a8cff'. */
  brandColor?: string;
}

/** Default CTA label when neither the brief nor the LLM provide one. */
const DEFAULT_CTA_LABEL = 'Más información';
/** Default brand accent. */
const DEFAULT_BRAND_COLOR = '#1a8cff';
/**
 * Placeholder unsubscribe URL used when the caller does not provide one.
 * The mailing route (CW-190 fase 2b) can override it with the provider's
 * unsubscribe token before sending.
 */
const DEFAULT_UNSUBSCRIBE_URL = '{{unsubscribe_url}}';
/** Outer background color of the email canvas. */
const CANVAS_BG = '#f4f4f4';
/** Footer background color. */
const FOOTER_BG = '#eeeeee';
/** Max output tokens for the structured-text LLM call. */
const CAMPAIGN_MAX_TOKENS = 2000;

// ---------------------------------------------------------------------------
// Test seams (dependency injection without touching node_modules).
// ---------------------------------------------------------------------------

type LlmGenerator = (options: GenerateOptions) => Promise<GenerateResult>;
type ImageGenerator = (options: GenerateImageOptions) => Promise<GenerateImageResult>;

let llmGenerate: LlmGenerator = generateContent;
let imageGenerator: ImageGenerator = generateImage;

/**
 * @summary Swap the LLM call used by the campaign engine (tests only).
 * @param fn - Replacement generator, or omit to restore the real `generateContent`.
 */
export function __setLlmGeneratorForTest(fn?: LlmGenerator) {
  llmGenerate = fn || generateContent;
}

/**
 * @summary Swap the image generator used for hero images (tests only).
 * @param fn - Replacement generator, or omit to restore the real `generateImage`.
 */
export function __setImageGeneratorForTest(fn?: ImageGenerator) {
  imageGenerator = fn || generateImage;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Escape a text value for safe interpolation into HTML attributes/bodies. */
function esc(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Accept only strict hex colors (#rgb / #rrggbb); anything else → undefined. */
function normalizeBrandColor(color?: string): string {
  const trimmed = (color || '').trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed) ? trimmed : DEFAULT_BRAND_COLOR;
}

/**
 * @summary Turn a public panel path into an absolute URL.
 * @description '/static/uploads/x.png' + 'https://panel.example.com' →
 * 'https://panel.example.com/static/uploads/x.png'. Already-absolute URLs are
 * returned unchanged; the base trailing slash is normalized away.
 */
export function absoluteMediaUrl(publicPath: string, baseUrl: string): string {
  const path = (publicPath || '').trim();
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = (baseUrl || '').trim().replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Normalize one feature entry coming from the LLM JSON. */
function normalizeFeature(entry: unknown): { title: string; text: string } | null {
  if (!entry || typeof entry !== 'object') return null;
  const { title, text } = entry as Record<string, unknown>;
  if (typeof title !== 'string' || !title.trim()) return null;
  return { title: title.trim(), text: typeof text === 'string' ? text.trim() : '' };
}

// ---------------------------------------------------------------------------
// HTML builder (pure)
// ---------------------------------------------------------------------------

type SocialKey = 'instagram' | 'facebook' | 'linkedin' | 'whatsapp';

const SOCIAL_LABELS: Array<{ key: SocialKey; label: string }> = [
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'whatsapp', label: 'WhatsApp' },
];

/**
 * @summary Build complete email-safe HTML from structured sections.
 * @description Table-based layout (600px), all styles inlined, MSO
 * conditional wrappers around the canvas and the CTA, text-only social links
 * (no hosted icons) and an always-present unsubscribe link in the footer.
 * All text inputs are HTML-escaped. The output never contains scripts or
 * inline event handlers.
 */
export function buildEmailHtml(sections: EmailSections): string {
  const brand = normalizeBrandColor(sections?.brandColor);
  const footer = sections?.footer;
  const companyName = (footer?.companyName || '').trim() || 'Tu empresa';
  const font = "font-family:Arial,Helvetica,sans-serif;";

  const parts: string[] = [];

  // Hero ---------------------------------------------------------------
  if (sections?.hero && sections.hero.title.trim()) {
    const hero = sections.hero;
    if (hero.imageUrl && hero.imageUrl.trim()) {
      parts.push(
        `<tr><td style="padding:0;"><img src="${esc(hero.imageUrl.trim())}" width="600" alt="" ` +
        `style="display:block;width:100%;max-width:600px;height:auto;border:0;"/></td></tr>`
      );
    }
    const subtitle = hero.subtitle && hero.subtitle.trim()
      ? `<p style="margin:12px 0 0 0;${font}font-size:16px;line-height:22px;color:#ffffff;">${esc(hero.subtitle.trim())}</p>`
      : '';
    parts.push(
      `<tr><td align="center" bgcolor="${brand}" style="background-color:${brand};padding:36px 24px;">` +
      `<h1 style="margin:0;${font}font-size:26px;line-height:32px;color:#ffffff;font-weight:bold;">${esc(hero.title.trim())}</h1>` +
      `${subtitle}</td></tr>`
    );
  }

  // Features -------------------------------------------------------------
  for (const feature of sections?.features || []) {
    if (!feature.title.trim()) continue;
    const text = feature.text.trim()
      ? `<p style="margin:8px 0 0 0;${font}font-size:15px;line-height:21px;color:#444444;">${esc(feature.text.trim())}</p>`
      : '';
    parts.push(
      `<tr><td style="padding:20px 24px 0 24px;">` +
      `<h2 style="margin:0;${font}font-size:18px;line-height:24px;color:#222222;font-weight:bold;">${esc(feature.title.trim())}</h2>` +
      `${text}</td></tr>`
    );
  }

  // Benefits -------------------------------------------------------------
  const benefits = (sections?.benefits || []).map((b) => (b || '').trim()).filter(Boolean);
  if (benefits.length) {
    const rows = benefits
      .map(
        (b) =>
          `<tr><td width="24" style="padding:4px 0 4px 24px;${font}font-size:15px;line-height:21px;color:${brand};vertical-align:top;">&bull;</td>` +
          `<td style="padding:4px 24px 4px 0;${font}font-size:15px;line-height:21px;color:#444444;">${esc(b)}</td></tr>`
      )
      .join('');
    parts.push(`<tr><td style="padding:8px 0 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table></td></tr>`);
  }

  // CTA ------------------------------------------------------------------
  if (sections?.cta && sections.cta.label.trim()) {
    const url = sections.cta.url.trim() || '#';
    parts.push(
      `<tr><td align="center" style="padding:32px 24px;">` +
      `<!--[if gte mso 9]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td align="center"><![endif]-->` +
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>` +
      `<td align="center" bgcolor="${brand}" style="border-radius:6px;background-color:${brand};">` +
      `<a href="${esc(url)}" target="_blank" style="display:inline-block;padding:14px 36px;${font}font-size:16px;line-height:20px;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;">${esc(sections.cta.label.trim())}</a>` +
      `</td></tr></table>` +
      `<!--[if gte mso 9]></td></tr></table><![endif]-->` +
      `</td></tr>`
    );
  }

  // Footer ---------------------------------------------------------------
  const socialLinks = footer?.socialLinks || {};
  const socials = SOCIAL_LABELS
    .filter(({ key }) => socialLinks[key] && socialLinks[key]!.trim())
    .map(({ key, label }) =>
      `<a href="${esc(socialLinks[key]!.trim())}" target="_blank" style="color:${brand};text-decoration:underline;">${label}</a>`
    )
    .join('<span style="color:#999999;">&nbsp;&middot;&nbsp;</span>');
  const tagline = footer?.tagline && footer.tagline.trim()
    ? `<p style="margin:8px 0 0 0;${font}font-size:13px;line-height:18px;color:#666666;">${esc(footer.tagline.trim())}</p>`
    : '';
  const socialRow = socials
    ? `<p style="margin:12px 0 0 0;${font}font-size:13px;line-height:18px;color:#666666;">${socials}</p>`
    : '';
  const unsubscribeUrl = (footer?.unsubscribeUrl || '').trim() || DEFAULT_UNSUBSCRIBE_URL;
  const footerBlock =
    `<tr><td align="center" bgcolor="${FOOTER_BG}" style="background-color:${FOOTER_BG};padding:24px;">` +
    `<p style="margin:0;${font}font-size:13px;line-height:18px;color:#666666;font-weight:bold;">${esc(companyName)}</p>` +
    `${tagline}${socialRow}` +
    `<p style="margin:16px 0 0 0;${font}font-size:12px;line-height:16px;color:#999999;">` +
    `Recibiste este correo porque formás parte de nuestra lista de contactos. ` +
    `<a href="${esc(unsubscribeUrl)}" style="color:#999999;text-decoration:underline;">Darse de baja</a>` +
    `</p></td></tr>`;

  return (
    `<!DOCTYPE html>` +
    `<html lang="es" xmlns="http://www.w3.org/1999/xhtml">` +
    `<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/>` +
    `<title>${esc(companyName)}</title>` +
    `<!--[if mso]><style>table{border-collapse:collapse;}</style><![endif]-->` +
    `</head>` +
    `<body style="margin:0;padding:0;background-color:${CANVAS_BG};">` +
    `<!--[if gte mso 9]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${CANVAS_BG};">` +
    `<tr><td align="center" style="padding:24px 12px;">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;">` +
    parts.join('') +
    `</table>` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;">` +
    footerBlock +
    `</table>` +
    `</td></tr></table>` +
    `<!--[if gte mso 9]></td></tr></table><![endif]-->` +
    `</body></html>`
  );
}

// ---------------------------------------------------------------------------
// LLM prompt + JSON parsing
// ---------------------------------------------------------------------------

/** Internal normalized shape of the LLM JSON payload. */
interface CampaignTexts {
  subject: string;
  previewText: string;
  heroTitle: string;
  heroSubtitle: string;
  features: Array<{ title: string; text: string }>;
  benefits: string[];
  ctaLabel: string;
}

/**
 * @summary Build the user prompt that asks the LLM for structured text only.
 * @description Includes the word "email" on purpose so the LLM router detects
 * the copywriting task (copy_es) and injects its on-rails prompt on top of
 * the master prompt, brand voice and guardrails. The model is explicitly
 * forbidden from returning HTML or geo-referenced content.
 */
function buildCampaignPrompt(input: CampaignAIBrief): string {
  const lines = [
    'Escribí los textos de una campaña de email de marketing.',
    '',
    'Devolvé ÚNICAMENTE un objeto JSON válido (sin markdown, sin bloques de código, sin explicaciones, sin metatexto) con esta forma exacta:',
    '{',
    '  "subject": "asunto del correo, máximo 90 caracteres, sin emojis",',
    '  "previewText": "texto de preheader, máximo 140 caracteres",',
    '  "heroTitle": "titular principal del hero",',
    '  "heroSubtitle": "bajada del hero",',
    '  "features": [{"title": "título de la característica", "text": "descripción breve"}],',
    '  "benefits": ["beneficio 1", "beneficio 2"],',
    '  "ctaLabel": "texto corto para el botón de acción"',
    '}',
    '',
    'Reglas estrictas:',
    '- Español rioplatense con voseo (usá "vos", "tenés", "podés", "querés").',
    '- Incluí entre 2 y 4 features y entre 3 y 5 beneficios.',
    '- NO incluyas HTML, URLs inventadas ni georreferencia (no menciones ciudades, países ni ubicaciones).',
    '- NO uses emojis.',
    '',
    `Brief de la campaña: ${input.brief.trim()}`,
  ];
  if (input.goal?.trim()) lines.push(`Objetivo: ${input.goal.trim()}.`);
  if (input.tone?.trim()) lines.push(`Tono: ${input.tone.trim()}.`);
  if (input.ctaLabel?.trim()) lines.push(`Texto del botón CTA (usalo tal cual): ${input.ctaLabel.trim()}.`);
  if (input.companyName?.trim()) lines.push(`Empresa: ${input.companyName.trim()}.`);
  if (input.tagline?.trim()) lines.push(`Tagline: ${input.tagline.trim()}.`);
  return lines.join('\n');
}

/**
 * @summary Extract and parse the JSON object from a model response.
 * @throws Error when no JSON object can be recovered.
 */
function extractCampaignJson(text: string): Record<string, unknown> {
  let cleaned = (text || '').trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('La respuesta del LLM no incluyó un objeto JSON válido.');
  }
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch (err: any) {
    throw new Error(`La respuesta del LLM no incluyó un JSON parseable: ${err.message}`);
  }
}

/** Normalize the raw LLM JSON into validated text fields with safe fallbacks. */
function normalizeCampaignTexts(raw: Record<string, unknown>): CampaignTexts {
  const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
  const list = (value: unknown): string[] =>
    Array.isArray(value) ? value.map((v) => str(v)).filter(Boolean) : [];
  const features: Array<{ title: string; text: string }> = [];
  if (Array.isArray(raw.features)) {
    for (const entry of raw.features) {
      const normalized = normalizeFeature(entry);
      if (normalized) features.push(normalized);
    }
  }
  return {
    subject: str(raw.subject).slice(0, 200),
    previewText: str(raw.previewText).slice(0, 300),
    heroTitle: str(raw.heroTitle),
    heroSubtitle: str(raw.heroSubtitle),
    features,
    benefits: list(raw.benefits),
    ctaLabel: str(raw.ctaLabel),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * @summary Generate a complete email campaign with the panel's LLM.
 * @description Asks the LLM only for structured texts (subject, preview,
 * hero copy, features, benefits, CTA label) and builds the final email-safe
 * HTML with {@link buildEmailHtml}. The hero image is NOT generated here; if
 * `input.heroImageUrl` is provided it is embedded, otherwise the hero renders
 * without an image (use {@link generateCampaignHeroImage} as a separate step).
 *
 * @param input - Campaign brief.
 * @returns Subject, preview text and complete HTML.
 * @throws Error when the brief is empty or the LLM fails/unparseable.
 */
export async function generateCampaignWithAI(input: CampaignAIBrief): Promise<GeneratedCampaign> {
  if (!input || typeof input.brief !== 'string' || !input.brief.trim()) {
    throw new Error('El brief de la campaña es obligatorio.');
  }

  const result = await llmGenerate({
    prompt: buildCampaignPrompt(input),
    maxTokens: CAMPAIGN_MAX_TOKENS,
    temperature: 0.7,
  });
  if (!result.success || !result.text.trim()) {
    throw new Error(result.error || 'El LLM no devolvió contenido para la campaña.');
  }

  const texts = normalizeCampaignTexts(extractCampaignJson(result.text));

  const subject = texts.subject || input.brief.trim().slice(0, 90);
  const previewText = texts.previewText || subject;
  const heroTitle = texts.heroTitle || subject;
  const brandColor = normalizeBrandColor(input.brandColor);
  const ctaLabel = (input.ctaLabel || '').trim() || texts.ctaLabel || DEFAULT_CTA_LABEL;

  const sections: EmailSections = {
    hero: {
      title: heroTitle,
      subtitle: texts.heroSubtitle || undefined,
      imageUrl: input.heroImageUrl?.trim() || undefined,
    },
    features: texts.features.length ? texts.features : undefined,
    benefits: texts.benefits.length ? texts.benefits : undefined,
    cta: {
      label: ctaLabel,
      url: input.socialLinks?.website?.trim() || '#',
    },
    footer: {
      companyName: input.companyName?.trim() || 'Tu empresa',
      tagline: input.tagline?.trim() || undefined,
      socialLinks: input.socialLinks,
      unsubscribeUrl: input.unsubscribeUrl?.trim() || DEFAULT_UNSUBSCRIBE_URL,
    },
    brandColor,
  };

  return { subject, previewText, html: buildEmailHtml(sections) };
}

/**
 * @summary Generate a hero image for a campaign via the image pipeline.
 * @description Builds the full branded prompt (master prompt + brand
 * variables through `buildImagePromptFromUserPrompt`, blog 1200x675 format)
 * and generates through `generateImage`, which persists the asset under
 * `public/generated` and returns its public path. The returned URL is
 * absolute, served from the panel's public base (`config.panelUrl`).
 *
 * @param prompt - Free-text description of the desired hero image.
 * @returns `{ success: true, url }` with the absolute URL, or `{ success: false, error }`.
 */
export async function generateCampaignHeroImage(
  prompt: string
): Promise<{ success: boolean; url?: string; error?: string }> {
  const trimmed = (prompt || '').trim();
  if (!trimmed) {
    return { success: false, error: 'Hay que indicar un prompt para la imagen.' };
  }
  try {
    const fullPrompt = buildImagePromptFromUserPrompt(trimmed, 'blog');
    const result = await imageGenerator({
      prompt: fullPrompt,
      slug: 'mailing-hero',
      network: 'blog',
    });
    if (!result.success || !result.path) {
      return { success: false, error: result.error || 'La generación de la imagen falló.' };
    }
    return { success: true, url: absoluteMediaUrl(result.path, config.panelUrl) };
  } catch (err: any) {
    logger.error('[mailing-ai] Error generando hero image:', err?.message);
    return { success: false, error: err?.message || 'Error inesperado generando la imagen.' };
  }
}
