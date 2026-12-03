import { assertAgentEnabled } from './agent-killswitch';
/**
 * @file image-generation.ts
 * @brief AI image generation, editing and social-network variant pipeline.
 *
 * @description
 * Generates images through multiple providers (Pollinations, OpenAI, Stability,
 * Flux/Together/Replicate/Fal and local Stable Diffusion), supports img2img
 * editing with reference images, applies optional brand overlays and produces
 * resized variants for each social network. Generated assets are saved under
 * `public/generated` and memory entries are recorded for future reuse.
 *
 * Responsibilities:
 *   - Build image prompts from master prompts, brand variables and network sizes.
 *   - Normalize provider config from DB or environment fallbacks.
 *   - Generate images via text-to-image and image-to-image paths.
 *   - Fallback from img2img to vision-description mode when a provider lacks support.
 *   - Apply brand overlays through `image-branding.ts`.
 *   - Generate per-network variants and persist them in the database.
 *   - Test image configurations with a small prompt.
 *
 * Related files:
 *   - `config.ts`: image generation defaults.
 *   - `db.ts`: image configs, prompt references, variant storage, composition records.
 *   - `image.ts`: image processing, filename sanitization and variant generation.
 *   - `image-branding.ts`: brand overlay application.
 *   - `brand.ts`: brand template rendering.
 *   - `llm.ts`: vision-based image analysis for reference editing.
 *   - `security.ts`: SSRF allow-list checks.
 *   - `memory.ts`: memory logging.
 *   - `master-prompts.ts`: master prompt retrieval.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';
import { config } from './config';
import { logger } from './logger';
import {
  getDefaultImageConfig,
  getImageConfigById,
  type ImageConfig,
  getPromptByName,
  getImagePromptReferences,
} from './db';
import { getImageMasterPrompt } from './master-prompts';
import {
  processUploadedImage,
  sanitizeFilename,
  generateImageVariants,
  type ImageVariantInfo,
} from './image';
import {
  createImageVariant,
  deleteImageVariants,

} from './db';
import { remember } from './memory';
import { applyBranding, type BrandingOptions } from './image-branding';
import { renderBrandTemplate } from './brand';
import { analyzeImageForEditing, buildSystemPrompt } from './llm';
import { assertUrlAllowed, pinnedFetch } from './security';

/** Supported image generation providers. */
export type ImageProvider = 'pollinations' | 'openai' | 'stability' | 'flux' | 'local';

/**
 * @summary Options for `generateImage`.
 */
export interface GenerateImageOptions {
  /** Full image prompt (used when `customPrompt` is not provided internally). */
  prompt: string;
  /** Optional specific DB image config. */
  config?: ImageConfig;
  /** Filename slug for the generated asset. */
  slug?: string;
  /** Target social network (affects aspect ratio). */
  network?: string;
  /** Whether to apply brand overlay; can be partial options. */
  branding?: boolean | Partial<BrandingOptions>;
  /** Path to a reference image for img2img editing. */
  referenceImagePath?: string;
  /** Natural-language edit instruction when using a reference image. */
  editInstruction?: string;
  /** Generate resized variants for these networks. */
  generateVariants?: string[];
  /** Force a master image size; used automatically when variants are requested. */
  masterSize?: string;
}

/**
 * @summary Result returned by image generation functions.
 */
export interface GenerateImageResult {
  /** Whether generation and saving succeeded. */
  success: boolean;
  /** Public path to the generated image. */
  path?: string;
  /** Public URL to the generated image. */
  url?: string;
  /** Final filename. */
  filename?: string;
  /** Human-readable error on failure. */
  error?: string;
  /** Generated network variants when requested. */
  variants?: ImageVariantInfo[];
}

/**
 * @summary Normalized image provider configuration.
 */
export interface NormalizedImageConfig {
  provider: ImageProvider;
  apiKey: string;
  endpoint: string;
  model: string;
  size: string;
  steps: number;
}

/**
 * @summary Target dimensions for each supported social network.
 * @description Used to build network instructions and to generate variants.
 */
export const NETWORK_SIZES: Record<string, { width: number; height: number }> = {
  linkedin: { width: 1200, height: 627 },
  twitter: { width: 1600, height: 900 },
  x: { width: 1600, height: 900 },
  facebook: { width: 1200, height: 630 },
  instagram: { width: 1080, height: 1080 },
  bluesky: { width: 1200, height: 628 },
  pinterest: { width: 1000, height: 1500 },
  google_business: { width: 1200, height: 900 },
  tiktok: { width: 1080, height: 1920 },
  blog: { width: 1200, height: 675 },
};

/** Default master prompt for image editing when no DB prompt is stored. */
const DEFAULT_IMAGE_EDIT_MASTER_PROMPT = `A partir de la imagen de referencia, generá una nueva imagen que mantenga la composición, estilo, iluminación y elementos principales, aplicando el siguiente cambio: {{edit_instruction}}.

Marca: {{company_name}}.
Colores corporativos: fondo {{primary_color}}, acento {{accent_color}}.

Restricciones:
- NO agregues texto, letras, números, URLs ni slogans en la imagen.
- NO incluyas logos de terceros ni marcas ajenas.
- Mantené la coherencia técnica y profesional de {{company_name}}.`;

/**
 * @summary Return the pixel dimensions for a social network.
 *
 * @param network - Network key (e.g. `linkedin`).
 * @returns Width/height object; defaults to 1024x1024.
 *
 * @example
 * ```ts
 * const size = getNetworkSize('instagram'); // => { width: 1080, height: 1080 }
 * ```
 */
export function getNetworkSize(network?: string): { width: number; height: number } {
  return NETWORK_SIZES[network || ''] || { width: 1024, height: 1024 };
}

/**
 * @summary Build a complete image generation prompt.
 * @description Renders the image master prompt with brand variables, appends
 * visual references from the database, adds a network-specific size instruction
 * and wraps everything with the system master prompt.
 *
 * @param topic - Topic text used when no custom prompt is supplied.
 * @param network - Target network for aspect ratio.
 * @param customPrompt - Optional user-supplied prompt body.
 * @param editInstruction - Optional edit instruction (switches to the edit master prompt).
 * @returns Fully assembled prompt string.
 */
export function buildImagePrompt(topic: string, network?: string, customPrompt?: string, editInstruction?: string): string {
  const isEdit = !!editInstruction;
  const renderedDomain = isEdit
    ? renderBrandTemplate(
        (getPromptByName('image_edit_master')?.content || DEFAULT_IMAGE_EDIT_MASTER_PROMPT).replace(/\{\{edit_instruction\}\}/g, editInstruction!)
      )
    : getImageMasterPrompt();
  const references = getImagePromptReferences(isEdit ? 'image_edit_master' : 'image_master');
  const referencesBlock = references.length
    ? `\n\nReferencias visuales adjuntas:\n${references
        .filter((r) => r.description && r.description.trim().length > 0)
        .map((r) => `- ${r.description!.trim()}`)
        .join('\n')}`
    : '';
  const size = getNetworkSize(network);
  const networkInstruction = network && NETWORK_SIZES[network]
    ? `Formato recomendado para ${network}: ${size.width}x${size.height} píxeles. Adaptá la composición a esta proporción.`
    : `Proporción objetivo: ${size.width}x${size.height}.`;
  const userPrompt = customPrompt?.trim()
    ? `${customPrompt.trim()}\n\n${networkInstruction}${referencesBlock}`
    : `Tema: ${topic}.\nRed objetivo: ${network || 'genérica'}.\n${networkInstruction}${referencesBlock}`;
  const systemMaster = buildSystemPrompt();
  return `${systemMaster}\n\n--- MASTER PROMPT IMAGEN ---\n\n${renderedDomain}\n\n--- PROMPT DEL USUARIO ---\n\n${userPrompt}`;
}

/**
 * @summary Build a complete image prompt from a free user prompt.
 * @description Convenience wrapper around `buildImagePrompt` for direct
 * generators and video reference images.
 *
 * @param userPrompt - Free user prompt.
 * @param network - Target network.
 * @param editInstruction - Optional edit instruction.
 * @returns Fully assembled prompt string.
 *
 * @example
 * ```ts
 * const prompt = buildImagePromptFromUserPrompt('datacenter futurista', 'linkedin');
 * ```
 */
export function buildImagePromptFromUserPrompt(userPrompt: string, network?: string, editInstruction?: string): string {
  return buildImagePrompt('', network, userPrompt, editInstruction);
}

/**
 * @summary Normalize active image config into a provider-ready object.
 *
 * @param preferredConfig - Optional DB config; otherwise the default active config is used.
 * @returns Normalized config with provider, key, endpoint, model, size and steps.
 */
export function getImageGenerationConfig(preferredConfig?: ImageConfig): NormalizedImageConfig {
  const cfg = preferredConfig || getDefaultImageConfig();
  const fallback = config.imageGeneration;
  return {
    provider: (cfg?.provider || fallback.provider) as ImageProvider,
    apiKey: cfg?.api_key || fallback.apiKey || '',
    endpoint: (cfg?.endpoint || fallback.endpoint || '').replace(/\/$/, ''),
    model: cfg?.model || fallback.model || '',
    size: cfg?.size || fallback.size || '1024x1024',
    steps: cfg?.steps ?? fallback.steps ?? 30,
  };
}

/**
 * @summary Choose a default master size suitable for generating variants.
 * @description OpenAI and local providers have fixed or conservative sizes;
 * otherwise a large square master is used.
 *
 * @param cfg - Normalized image config.
 * @returns Size string such as `1792x1024` or `1536x1536`.
 */
export function getDefaultMasterSize(cfg: NormalizedImageConfig): string {
  // Algunos providers tienen tamaños fijos. Elegimos el más grande seguro disponible.
  if (cfg.provider === 'openai') return '1792x1024';
  if (cfg.provider === 'local') return '1024x1024';
  return '1536x1536';
}

/**
 * @summary Parse a `WxH` size string into numbers.
 *
 * @param size - Size string.
 * @returns Width/height object with 1024 fallbacks.
 */
function parseSize(size: string): { width: number; height: number } {
  const [w, h] = size.split('x').map((v) => parseInt(v.trim(), 10));
  return { width: Number.isFinite(w) ? w : 1024, height: Number.isFinite(h) ? h : 1024 };
}

/**
 * @summary Generate a random seed for reproducible requests.
 *
 * @returns Integer between 0 and 999,999,999.
 */
function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

/**
 * @summary Resolve a public image path to an absolute filesystem path.
 * @description Handles `/generated/`, `public/` and bare filename conventions.
 *
 * @param imagePath - Public or relative image path.
 * @returns Absolute filesystem path.
 */
function resolveImageFilePath(imagePath: string): string {
  if (imagePath.startsWith('/generated/')) {
    return resolve(config.siteRoot, 'public', imagePath.replace(/^\//, ''));
  }
  if (imagePath.startsWith('public/')) {
    return resolve(config.siteRoot, imagePath);
  }
  if (imagePath.startsWith('/')) {
    return resolve(config.siteRoot, 'public', imagePath.replace(/^\//, ''));
  }
  return resolve(config.siteRoot, 'public', 'generated', 'references', imagePath);
}

/**
 * @summary Resolve a public image path to a full URL.
 *
 * @param imagePath - Public or relative image path.
 * @returns Absolute panel URL.
 */
function resolveImageUrl(imagePath: string): string {
  const base = config.panelUrl.replace(/\/$/, '');
  if (imagePath.startsWith('/generated/') || imagePath.startsWith('/blog/') || imagePath.startsWith('/static/')) {
    return `${base}${imagePath}`;
  }
  if (imagePath.startsWith('public/')) {
    return `${base}/${imagePath.replace(/^public\//, '')}`;
  }
  if (imagePath.startsWith('/')) {
    return `${base}${imagePath}`;
  }
  return `${base}/generated/references/${imagePath}`;
}

/**
 * @summary Encode a local image file as a base64 string.
 *
 * @param imagePath - Path to the image.
 * @returns Base64-encoded file contents.
 */
function imageToBase64(imagePath: string): string {
  const filePath = resolveImageFilePath(imagePath);
  const buffer = readFileSync(filePath);
  return Buffer.from(buffer).toString('base64');
}

/**
 * @summary Download an image from a remote URL.
 *
 * @param imageUrl - URL to fetch.
 * @returns Buffer and detected MIME type.
 * @throws When the HTTP request fails.
 */
async function fetchImageBuffer(imageUrl: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const res = await fetch(imageUrl);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimeType = res.headers.get('content-type') || 'image/jpeg';
  return { buffer, mimeType };
}

/**
 * @summary Save a generated image buffer to disk with optional branding.
 * @description Applies brand overlay when enabled, sanitizes the slug, derives a
 * unique filename and writes the final webp through `processUploadedImage`.
 *
 * @param buffer - Raw image bytes.
 * @param mimeType - Original MIME type.
 * @param slug - Filename slug.
 * @param width - Target width.
 * @param height - Target height.
 * @param branding - Branding flag or options.
 * @returns Generation result with public path.
 */
async function saveGeneratedImage(
  buffer: Buffer,
  mimeType: string,
  slug: string,
  width: number,
  height: number,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  let finalBuffer = buffer;
  let finalMimeType = mimeType;

  const shouldBrand = branding === true || (branding && typeof branding === 'object') || config.imageGeneration.brandingEnabled;
  if (shouldBrand) {
    const brandingOpts = typeof branding === 'object' ? branding : {};
    const branded = await applyBranding(buffer, mimeType, brandingOpts);
    if (branded.success && branded.buffer) {
      finalBuffer = branded.buffer;
      finalMimeType = 'image/webp';
    }
  }

  const safeSlug = sanitizeFilename(slug || 'gen');
  const seed = randomSeed();
  const filename = `${safeSlug}-${seed}.webp`;
  const processed = processUploadedImage(finalBuffer, finalMimeType, 'generated', slug, {
    targetDir: 'generated',
    filename,
    width,
    height,
    resize: false,
    quality: 85,
  });
  if (!processed.success) {
    return { success: false, error: processed.error };
  }
  return {
    success: true,
    path: processed.url,
    url: processed.url,
    filename: processed.filename,
  };
}

/**
 * @summary Generate an image using Pollinations AI.
 *
 * @param prompt - Final prompt.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithPollinations(
  prompt: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();
  const encoded = encodeURIComponent(prompt);
  const url = `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&nologo=true&seed=${seed}&enhance=true`;

  try {
    const { buffer, mimeType } = await fetchImageBuffer(url);
    return saveGeneratedImage(buffer, mimeType, slug, width, height, branding);
  } catch (err: any) {
    return { success: false, error: `Pollinations error: ${err.message}` };
  }
}

/**
 * @summary Generate an image using OpenAI DALL-E.
 *
 * @param prompt - Final prompt.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithOpenAI(
  prompt: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  const endpoint = cfg.endpoint || 'https://api.openai.com/v1';
  const model = cfg.model || 'dall-e-3';
  const size = cfg.size || '1024x1024';

  if (!cfg.apiKey) {
    return { success: false, error: 'Falta IMAGE_API_KEY para OpenAI.' };
  }

  const ssrfError = await assertUrlAllowed(`${endpoint}/images/generations`);
  if (ssrfError) {
    return { success: false, error: `OpenAI error: ${ssrfError}` };
  }

  try {
    const res = await pinnedFetch(`${endpoint}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model,
        prompt,
        n: 1,
        size,
        response_format: 'b64_json',
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }

    const data: any = await res.json();
    const b64 = data.data?.[0]?.b64_json;
    if (!b64) {
      throw new Error('La respuesta no incluyó imagen en base64');
    }

    const { width, height } = parseSize(size);
    const buffer = Buffer.from(b64, 'base64');
    return saveGeneratedImage(buffer, 'image/png', slug, width, height, branding);
  } catch (err: any) {
    return { success: false, error: `OpenAI error: ${err.message}` };
  }
}

/**
 * @summary Generate an image using Stability AI.
 *
 * @param prompt - Final prompt.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithStability(
  prompt: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  const endpoint = cfg.endpoint || 'https://api.stability.ai/v1';
  const model = cfg.model || 'sd3-medium';
  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();

  if (!cfg.apiKey) {
    return { success: false, error: 'Falta IMAGE_API_KEY para Stability AI.' };
  }

  const ssrfError = await assertUrlAllowed(`${endpoint}/generation/${model}/text-to-image`);
  if (ssrfError) {
    return { success: false, error: `Stability AI error: ${ssrfError}` };
  }

  try {
    const res = await pinnedFetch(`${endpoint}/generation/${model}/text-to-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        text_prompts: [{ text: prompt, weight: 1 }],
        cfg_scale: 7,
        samples: 1,
        steps: cfg.steps,
        seed,
        width,
        height,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }

    const data: any = await res.json();
    const b64 = data.artifacts?.[0]?.base64;
    if (!b64) {
      throw new Error('La respuesta no incluyó imagen');
    }

    const buffer = Buffer.from(b64, 'base64');
    return saveGeneratedImage(buffer, 'image/png', slug, width, height, branding);
  } catch (err: any) {
    return { success: false, error: `Stability AI error: ${err.message}` };
  }
}

/**
 * @summary Extract an image URL from a Flux-style response.
 * @description Flux-compatible endpoints (Together, Replicate, Fal) vary in
 * response shape; this helper tries the common variants.
 *
 * @param data - Parsed JSON response.
 * @returns URL string or `undefined`.
 */
function findFluxImageUrl(data: any): string | undefined {
  return data.images?.[0]?.url
    || data.output?.url
    || data.output
    || data.image?.url
    || data.image;
}

/**
 * @summary Extract a base64 image from a Flux-style response.
 *
 * @param data - Parsed JSON response.
 * @returns Base64 string or `undefined`.
 */
function findFluxBase64(data: any): string | undefined {
  return data.images?.[0]?.b64_json
    || data.images?.[0]?.base64
    || data.output?.b64_json
    || data.output?.base64
    || data.image?.b64_json
    || data.image?.base64;
}

/**
 * @summary Generate an image using a Flux-compatible endpoint.
 * @description Supports Together, Replicate, Fal and other endpoints that accept
 * `{ model, prompt, width, height, steps, seed, response_format }`.
 *
 * @param prompt - Final prompt.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithFlux(
  prompt: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  if (!cfg.endpoint) {
    return { success: false, error: 'Falta IMAGE_ENDPOINT para Flux (Together/Replicate/Fal).' };
  }
  if (!cfg.apiKey) {
    return { success: false, error: 'Falta IMAGE_API_KEY para Flux.' };
  }

  const ssrfError = await assertUrlAllowed(cfg.endpoint);
  if (ssrfError) {
    return { success: false, error: `Flux error: ${ssrfError}` };
  }

  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();

  try {
    const res = await pinnedFetch(cfg.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || undefined,
        prompt,
        width,
        height,
        steps: cfg.steps,
        seed,
        response_format: 'url',
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }

    const data: any = await res.json();
    const imageUrl = findFluxImageUrl(data);
    if (imageUrl) {
      const { buffer, mimeType } = await fetchImageBuffer(imageUrl);
      return saveGeneratedImage(buffer, mimeType, slug, width, height, branding);
    }

    const b64 = findFluxBase64(data);
    if (b64) {
      const buffer = Buffer.from(b64, 'base64');
      return saveGeneratedImage(buffer, 'image/png', slug, width, height, branding);
    }

    throw new Error('La respuesta no incluyó URL ni imagen en base64');
  } catch (err: any) {
    return { success: false, error: `Flux error: ${err.message}` };
  }
}

/**
 * @summary Generate an image using a local Stable Diffusion API.
 * @description Calls the AUTOMATIC1111-compatible `/sdapi/v1/txt2img` endpoint.
 *
 * @param prompt - Final prompt.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithLocal(
  prompt: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  const endpoint = cfg.endpoint || 'http://127.0.0.1:7860';

  const ssrfError = await assertUrlAllowed(`${endpoint}/sdapi/v1/txt2img`);
  if (ssrfError) {
    return { success: false, error: `Local API error: ${ssrfError}` };
  }

  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();

  try {
    const res = await pinnedFetch(`${endpoint}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        width,
        height,
        steps: cfg.steps,
        seed,
        n_iter: 1,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }

    const data: any = await res.json();
    const b64 = data.images?.[0];
    if (!b64) {
      throw new Error('La respuesta no incluyó imagen');
    }

    const buffer = Buffer.from(b64, 'base64');
    return saveGeneratedImage(buffer, 'image/png', slug, width, height, branding);
  } catch (err: any) {
    return { success: false, error: `Local API error: ${err.message}` };
  }
}

/**
 * @summary img2img generation using Pollinations.
 *
 * @param prompt - Final prompt.
 * @param referenceImagePath - Path to the reference image.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithPollinationsImg2Img(
  prompt: string,
  referenceImagePath: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();
  const encodedPrompt = encodeURIComponent(prompt);
  const imageUrl = resolveImageUrl(referenceImagePath);
  const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?image=${encodeURIComponent(imageUrl)}&width=${width}&height=${height}&nologo=true&seed=${seed}&enhance=true`;

  try {
    const { buffer, mimeType } = await fetchImageBuffer(url);
    return saveGeneratedImage(buffer, mimeType, slug, width, height, branding);
  } catch (err: any) {
    return { success: false, error: `Pollinations img2img error: ${err.message}` };
  }
}

/**
 * @summary img2img generation using Stability AI.
 *
 * @param prompt - Final prompt.
 * @param referenceImagePath - Path to the reference image.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithStabilityImg2Img(
  prompt: string,
  referenceImagePath: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  const endpoint = cfg.endpoint || 'https://api.stability.ai/v1';
  const model = cfg.model || 'sd3-medium';
  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();

  if (!cfg.apiKey) {
    return { success: false, error: 'Falta IMAGE_API_KEY para Stability AI.' };
  }

  const ssrfError = await assertUrlAllowed(`${endpoint}/generation/${model}/image-to-image`);
  if (ssrfError) {
    return { success: false, error: `Stability AI img2img error: ${ssrfError}` };
  }

  try {
    const initImage = imageToBase64(referenceImagePath);
    const res = await pinnedFetch(`${endpoint}/generation/${model}/image-to-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        text_prompts: [{ text: prompt, weight: 1 }],
        init_image: initImage,
        cfg_scale: 7,
        samples: 1,
        steps: cfg.steps,
        seed,
        width,
        height,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }

    const data: any = await res.json();
    const b64 = data.artifacts?.[0]?.base64;
    if (!b64) {
      throw new Error('La respuesta no incluyó imagen');
    }

    const buffer = Buffer.from(b64, 'base64');
    return saveGeneratedImage(buffer, 'image/png', slug, width, height, branding);
  } catch (err: any) {
    return { success: false, error: `Stability AI img2img error: ${err.message}` };
  }
}

/**
 * @summary img2img generation using a local Stable Diffusion API.
 *
 * @param prompt - Final prompt.
 * @param referenceImagePath - Path to the reference image.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithLocalImg2Img(
  prompt: string,
  referenceImagePath: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  const endpoint = cfg.endpoint || 'http://127.0.0.1:7860';

  const ssrfError = await assertUrlAllowed(`${endpoint}/sdapi/v1/img2img`);
  if (ssrfError) {
    return { success: false, error: `Local API img2img error: ${ssrfError}` };
  }

  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();

  try {
    const initImage = imageToBase64(referenceImagePath);
    const res = await pinnedFetch(`${endpoint}/sdapi/v1/img2img`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        init_images: [initImage],
        width,
        height,
        steps: cfg.steps,
        seed,
        n_iter: 1,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }

    const data: any = await res.json();
    const b64 = data.images?.[0];
    if (!b64) {
      throw new Error('La respuesta no incluyó imagen');
    }

    const buffer = Buffer.from(b64, 'base64');
    return saveGeneratedImage(buffer, 'image/png', slug, width, height, branding);
  } catch (err: any) {
    return { success: false, error: `Local API img2img error: ${err.message}` };
  }
}

/**
 * @summary img2img generation using a Flux-compatible endpoint.
 *
 * @param prompt - Final prompt.
 * @param referenceImagePath - Path to the reference image.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateWithFluxImg2Img(
  prompt: string,
  referenceImagePath: string,
  cfg: NormalizedImageConfig,
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  if (!cfg.endpoint) {
    return { success: false, error: 'Falta IMAGE_ENDPOINT para Flux (Together/Replicate/Fal).' };
  }
  if (!cfg.apiKey) {
    return { success: false, error: 'Falta IMAGE_API_KEY para Flux.' };
  }

  const ssrfError = await assertUrlAllowed(cfg.endpoint);
  if (ssrfError) {
    return { success: false, error: `Flux img2img error: ${ssrfError}` };
  }

  const { width, height } = parseSize(cfg.size);
  const seed = randomSeed();
  const imageUrl = resolveImageUrl(referenceImagePath);

  try {
    const res = await pinnedFetch(cfg.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || undefined,
        prompt,
        image_url: imageUrl,
        width,
        height,
        steps: cfg.steps,
        seed,
        response_format: 'url',
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }

    const data: any = await res.json();
    const resultUrl = findFluxImageUrl(data);
    if (resultUrl) {
      const { buffer, mimeType } = await fetchImageBuffer(resultUrl);
      return saveGeneratedImage(buffer, mimeType, slug, width, height, branding);
    }

    const b64 = findFluxBase64(data);
    if (b64) {
      const buffer = Buffer.from(b64, 'base64');
      return saveGeneratedImage(buffer, 'image/png', slug, width, height, branding);
    }

    throw new Error('La respuesta no incluyó URL ni imagen en base64');
  } catch (err: any) {
    return { success: false, error: `Flux img2img error: ${err.message}` };
  }
}

/**
 * @summary Describe a reference image for fallback text-to-image editing.
 * @description Tries vision analysis first; if it fails, returns a textual
 * fallback containing the path and instruction.
 *
 * @param referenceImagePath - Path to the reference image.
 * @param editInstruction - Natural-language edit instruction.
 * @returns Description string.
 */
export async function describeImageForEditing(referenceImagePath: string, editInstruction: string): Promise<string> {
  assertAgentEnabled(); // GNORM CW1: no external send/generation while the agent is off (jobs included)
  try {
    const result = await analyzeImageForEditing(referenceImagePath, editInstruction);
    if (result.success && result.text.trim()) {
      return result.text.trim();
    }
    logger.info('[describeImageForEditing] Análisis por visión falló, usando fallback textual:', result.error);
  } catch (e: any) {
    logger.error('[describeImageForEditing]', e.message);
  }
  return `Imagen de referencia: ${referenceImagePath}. Instrucción de edición: ${editInstruction}`;
}

/**
 * @summary Dispatch a text-to-image request to the configured provider.
 *
 * @param prompt - Final prompt.
 * @param cfg - Normalized config.
 * @param slug - Filename slug.
 * @param _network - Target network (reserved for future provider hints).
 * @param branding - Branding flag/options.
 * @returns Generation result.
 */
async function generateTextToImage(
  prompt: string,
  cfg: NormalizedImageConfig,
  slug: string,
  _network?: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<GenerateImageResult> {
  switch (cfg.provider) {
    case 'pollinations':
      return generateWithPollinations(prompt, cfg, slug, branding);
    case 'openai':
      return generateWithOpenAI(prompt, cfg, slug, branding);
    case 'stability':
      return generateWithStability(prompt, cfg, slug, branding);
    case 'flux':
      return generateWithFlux(prompt, cfg, slug, branding);
    case 'local':
      return generateWithLocal(prompt, cfg, slug, branding);
    default:
      return { success: false, error: `Provider de imágenes no soportado: ${cfg.provider}` };
  }
}

/**
 * @summary Main image generation entry point.
 * @description Handles both text-to-image and image-to-image workflows, applies
 * optional branding, records memory and generates social-network variants when
 * requested. If a provider does not support img2img (e.g. OpenAI) or the img2img
 * call fails, it falls back to describing the reference image and generating
 * from that description.
 *
 * @param options - Generation options.
 * @returns Generation result, possibly including variants.
 *
 * @example
 * ```ts
 * const result = await generateImage({
 *   prompt: 'Técnico instalando antena',
 *   network: 'linkedin',
 *   branding: true,
 * });
 * ```
 */
export async function generateImage(options: GenerateImageOptions): Promise<GenerateImageResult> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  let cfg = getImageGenerationConfig(options.config);
  const slug = options.slug || 'gen';
  const wantsVariants = options.generateVariants && options.generateVariants.length > 0;
  const masterSize = options.masterSize || (wantsVariants ? getDefaultMasterSize(cfg) : undefined);

  // Si se pidió masterSize o variantes, generar primero una imagen master grande.
  if (masterSize) {
    cfg = { ...cfg, size: masterSize };
  }

  let result: GenerateImageResult;

  if (options.referenceImagePath) {
    const editInstruction = options.editInstruction || '';
    switch (cfg.provider) {
      case 'pollinations':
        result = await generateWithPollinationsImg2Img(options.prompt, options.referenceImagePath, cfg, slug, options.branding);
        break;
      case 'stability':
        result = await generateWithStabilityImg2Img(options.prompt, options.referenceImagePath, cfg, slug, options.branding);
        break;
      case 'local':
        result = await generateWithLocalImg2Img(options.prompt, options.referenceImagePath, cfg, slug, options.branding);
        break;
      case 'flux':
        result = await generateWithFluxImg2Img(options.prompt, options.referenceImagePath, cfg, slug, options.branding);
        break;
      case 'openai':
        result = { success: false, error: 'DALL-E no soporta img2img.' };
        break;
      default:
        result = { success: false, error: `Provider de imágenes no soportado: ${cfg.provider}` };
    }

    // Fallback: si el provider no soporta img2img o falló, usar modo descripción.
    if (!result.success) {
      logger.info(`[generateImage] img2img no disponible para ${cfg.provider} (${result.error}). Usando modo descripción.`);
      const description = await describeImageForEditing(options.referenceImagePath, editInstruction);
      const fallbackPrompt = buildImagePrompt(
        options.prompt,
        options.network,
        `[modo descripción - imagen de referencia] ${description}. Cambio solicitado: ${editInstruction}`,
        editInstruction
      );
      result = await generateTextToImage(fallbackPrompt, cfg, slug, options.network, options.branding);
    }
  } else {
    result = await generateTextToImage(options.prompt, cfg, slug, options.network, options.branding);
  }

  if (result.success) {
    try {
      await remember('image_prompt', options.prompt, {
        provider: cfg.provider,
        network: options.network,
        slug,
        path: result.path,
        reference_image: options.referenceImagePath || undefined,
        edit_instruction: options.editInstruction || undefined,
      });
    } catch {
      // La memoria es opcional; no fallar la generación.
    }

    // Generar variantes para redes sociales si se solicitaron.
    if (wantsVariants && result.path) {
      try {
        const networks = options.generateVariants!.filter((n) => NETWORK_SIZES[n]);
        if (networks.length) {
          // Evitamos doble branding: el master ya se brandeó si options.branding estaba activo.
          const variantBranding = options.branding ? false : undefined;
          const variants = await generateImageVariants(result.path, NETWORK_SIZES, networks, slug, variantBranding);
          if (variants.length) {
            deleteImageVariants(result.path);
            for (const v of variants) {
              createImageVariant(result.path, v.network, v.path);
            }
            result.variants = variants;
            logger.info(`[generateImage] Se generaron ${variants.length} variantes para master ${result.path}`);
          }
        }
      } catch (err: any) {
        logger.error(`[generateImage] Error generando variantes: ${err.message}`);
      }
    }
  }

  return result;
}

/**
 * @summary Test an image configuration by generating a sample image.
 *
 * @param configId - Database id of the image config to test.
 * @returns Generation result for a fixed LinkedIn prompt.
 */
export async function testImageConfig(configId: number): Promise<GenerateImageResult> {
  const cfg = getImageConfigById(configId);
  if (!cfg) {
    return { success: false, error: 'Configuración no encontrada' };
  }
  const prompt = buildImagePrompt('Tecnología e ingeniería abstract background', 'linkedin');
  return generateImage({ prompt, config: cfg, slug: 'test', network: 'linkedin' });
}
