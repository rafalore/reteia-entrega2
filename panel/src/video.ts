import { assertAgentEnabled } from './agent-killswitch';
/**
 * @file video.ts
 * @brief AI video generation and ffmpeg-based post-production.
 *
 * @description
 * Generates short videos from images using cloud providers (Replicate, Fal.ai,
 * Runway) or a local ComfyUI instance. After generation it supports a full
 * post-production stage: branding overlay, animated text overlays and mixed
 * audio tracks, all rendered through ffmpeg. Compositions are stored under
 * `public/generated/videos/final`.
 *
 * Responsibilities:
 *   - Build video prompts from the video master prompt.
 *   - Normalize video config from DB or environment fallbacks.
 *   - Generate videos via Replicate, Fal.ai, ComfyUI and Runway.
 *   - Poll asynchronous providers (Replicate, ComfyUI) for results.
 *   - Download generated videos and save them locally.
 *   - Mix external audio into a generated video.
 *   - Render branding overlay as a transparent PNG via @napi-rs/canvas.
 *   - Build ffmpeg text-overlay filters (fade, slide-up, typewriter).
 *   - Render final post-produced video with branding, text and audio.
 *   - Test video configurations.
 *
 * Related files:
 *   - `config.ts`: video generation defaults and panel URL.
 *   - `db.ts`: video/audio config and job records.
 *   - `brand.ts`: brand colors, logo, company data and template rendering.
 *   - `security.ts`: SSRF allow-list checks.
 *   - `master-prompts.ts`: video master prompt retrieval.
 *   - `@napi-rs/canvas`: branding overlay rendering.
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { resolve, join, extname, basename, dirname } from 'path';
import { execSync, execFileSync } from 'child_process';
import * as Canvas from '@napi-rs/canvas';
import { config } from './config';
import { logger } from './logger';
import { getBrand, renderBrandTemplate } from './brand';

import { getDefaultVideoConfig, getVideoConfigById, type VideoConfig, getVideoJob, getAudioJob, type VideoProject, type TextOverlay } from './db';
import { assertUrlAllowed } from './security';
import { getVideoMasterPrompt } from './master-prompts';
import { notifyFfmpegMissing } from './media-settings';

/** Supported video generation providers. */
export type VideoProvider = 'replicate' | 'comfyui' | 'fal' | 'runway';

/**
 * @summary Options for `generateVideo`.
 */
export interface GenerateVideoOptions {
  /** Path to the initial/key image. */
  initialImagePath: string;
  /** Optional final image for image-to-video transitions. */
  finalImagePath?: string;
  /** Motion/direction prompt. */
  prompt?: string;
  /** Specific DB video config. */
  config?: VideoConfig;
  /** Filename slug. */
  slug?: string;
  /** Target duration in seconds (provider-dependent). */
  duration?: number;
  /** Frames per second (provider-dependent). */
  fps?: number;
}

/**
 * @summary Result of a video generation call.
 */
export interface GenerateVideoResult {
  /** Whether the video was generated and saved. */
  success: boolean;
  /** Public path to the video. */
  path?: string;
  /** Public URL to the video. */
  url?: string;
  /** Final filename. */
  filename?: string;
  /** Async prediction id (Replicate/ComfyUI). */
  predictionId?: string;
  /** Error message on failure. */
  error?: string;
}

/**
 * @summary Status of an asynchronous video prediction.
 */
export interface VideoPredictionStatus {
  /** Whether the status check itself succeeded. */
  success: boolean;
  /** Provider job status. */
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled' | 'unknown';
  /** URL of the finished video when `status` is `succeeded`. */
  resultUrl?: string;
  /** Error message when `status` is `failed`/`canceled`. */
  error?: string;
  /** Optional progress ratio 0-1 parsed from logs. */
  progress?: number;
}

/**
 * @summary Normalized video provider configuration.
 */
export interface NormalizedVideoConfig {
  provider: VideoProvider;
  apiKey: string;
  endpoint: string;
  model: string;
}

/** Pause execution for `ms` milliseconds. */
function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * @summary Build a video generation prompt.
 * @description Combines the rendered video master prompt with an optional
 * user motion/direction block. It does NOT prepend the conversational system
 * master: video models consume the whole prompt as creative direction, so
 * guardrails text would pollute the generated clip.
 *
 * @param userPrompt - Optional motion/direction prompt.
 * @param extraContext - Optional brand/context variables for template rendering.
 * @returns Fully assembled prompt string.
 */
export function buildVideoPrompt(userPrompt?: string, extraContext?: Record<string, string>): string {
  const domainMaster = getVideoMasterPrompt();
  const brand = getBrand();
  const renderedDomain = renderBrandTemplate(domainMaster, { ...brand, ...extraContext } as any);
  const userBlock = userPrompt?.trim()
    ? `Prompt de movimiento/dirección del usuario: ${userPrompt.trim()}`
    : 'Generá el video siguiendo las directrices del dominio.';
  return `--- MASTER PROMPT VIDEO ---\n\n${renderedDomain.trim()}\n\n--- PROMPT DEL USUARIO ---\n\n${userBlock}`;
}

/**
 * @summary Normalize active video config into a provider-ready object.
 *
 * @param preferredConfig - Optional DB config; otherwise the default active config is used.
 * @returns Normalized config with provider, key, endpoint and model.
 */
export function getVideoGenerationConfig(preferredConfig?: VideoConfig): NormalizedVideoConfig {
  const cfg = preferredConfig || getDefaultVideoConfig();
  const provider = (cfg?.provider || config.videoGeneration.provider || 'replicate') as VideoProvider;
  const fallbackEndpoint = provider === 'fal' ? 'https://queue.fal.run' : '';
  return {
    provider,
    apiKey: cfg?.api_key || config.videoGeneration.apiKey || '',
    endpoint: (cfg?.endpoint || config.videoGeneration.endpoint || fallbackEndpoint).replace(/\/$/, ''),
    model: cfg?.model || config.videoGeneration.model || '',
  };
}

/**
 * @summary Resolve a public image path to an absolute filesystem path.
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
 * @summary Encode a local image as a base64 data URL.
 *
 * @param imagePath - Local image path.
 * @returns Object with `dataUrl` and `mimeType`, or `null` on error.
 */
function imageToBase64(imagePath: string): { dataUrl: string; mimeType: string } | null {
  try {
    const filePath = resolveImageFilePath(imagePath);
    const buffer = readFileSync(filePath);
    const ext = extname(filePath).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    return { dataUrl, mimeType };
  } catch (err: any) {
    logger.error('[imageToBase64]', err.message);
    return null;
  }
}

/**
 * @summary Return (and create if needed) the generated videos directory.
 *
 * @returns Absolute path to `public/generated/videos`.
 */
function getGeneratedVideoDir(): string {
  const dir = resolve(config.siteRoot, 'public/generated/videos');
  const { mkdirSync, existsSync } = require('fs');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * @summary Save a generated video buffer to disk.
 *
 * @param buffer - Raw MP4 bytes.
 * @param _mimeType - MIME type (unused, videos are always mp4 here).
 * @param slug - Filename slug.
 * @returns Generation result with public URL.
 */
async function saveGeneratedVideo(buffer: Buffer, _mimeType: string, slug: string): Promise<GenerateVideoResult> {
  const safeSlug = sanitizeSlug(slug || 'video');
  const timestamp = Date.now();
  const filename = `${safeSlug}-${timestamp}.mp4`;

  // Process through processUploadedImage to ensure webp? No, video is mp4.
  const dir = getGeneratedVideoDir();
  const filepath = join(dir, filename);
  const { writeFileSync } = require('fs');
  writeFileSync(filepath, buffer);

  const url = `/generated/videos/${filename}`;
  return { success: true, path: url, url, filename };
}

/**
 * @summary Sanitize a string for use in filenames.
 *
 * @param name - Raw name.
 * @returns Lowercase, ASCII, hyphenated slug.
 */
function sanitizeSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * @summary Download a video from a remote URL.
 *
 * @param url - Video URL.
 * @returns Buffer and MIME type.
 * @throws When the HTTP request fails.
 */
async function downloadVideo(url: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} descargando video`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimeType = res.headers.get('content-type') || 'video/mp4';
  return { buffer, mimeType };
}

// ===== Replicate =====

/**
 * @summary Create a Replicate image-to-video prediction.
 *
 * @param initialImagePath - Path to the initial image.
 * @param finalImagePath - Optional final image path.
 * @param prompt - Motion/direction prompt.
 * @param cfg - Normalized video config.
 * @returns Object with success flag and optional prediction id.
 */
async function createReplicatePrediction(
  initialImagePath: string,
  finalImagePath: string | undefined,
  prompt: string,
  cfg: NormalizedVideoConfig
): Promise<{ success: boolean; predictionId?: string; error?: string }> {
  if (!cfg.apiKey) {
    return { success: false, error: 'Falta API key de Replicate.' };
  }
  const model = cfg.model || 'tencent/hunyuan-video';
  const initialImage = imageToBase64(initialImagePath);
  if (!initialImage) {
    return { success: false, error: 'No se pudo leer la imagen inicial.' };
  }

  const input: Record<string, any> = {
    prompt: prompt || 'Camera zoom in, cinematic motion',
    image: initialImage.dataUrl,
  };

  if (finalImagePath) {
    const finalImage = imageToBase64(finalImagePath);
    if (finalImage) {
      input.end_image = finalImage.dataUrl;
    }
  }

  try {
    const res = await fetch('https://api.replicate.com/v1/predictions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'wait=1',
      },
      body: JSON.stringify({ version: model.includes(':') ? model : undefined, model: model.includes(':') ? undefined : model, input }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `Replicate HTTP ${res.status}: ${text}` };
    }

    const data: any = await res.json();
    return { success: true, predictionId: data.id };
  } catch (err: any) {
    return { success: false, error: `Replicate error: ${err.message}` };
  }
}

/**
 * @summary Poll the status of a Replicate prediction.
 *
 * @param predictionId - Replicate prediction id.
 * @param apiKey - Replicate API key.
 * @returns Current prediction status and result URL when finished.
 */
export async function getReplicatePredictionStatus(predictionId: string, apiKey: string): Promise<VideoPredictionStatus> {
  try {
    const res = await fetch(`https://api.replicate.com/v1/predictions/${predictionId}`, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      const text = await res.text();
      return { success: false, status: 'unknown', error: `HTTP ${res.status}: ${text}` };
    }
    const data: any = await res.json();
    const status = data.status;
    if (status === 'succeeded') {
      const output = data.output;
      const resultUrl = Array.isArray(output) ? output[0] : typeof output === 'string' ? output : output?.url;
      return { success: true, status: 'succeeded', resultUrl };
    }
    if (status === 'failed' || status === 'canceled') {
      return { success: false, status, error: data.error || 'Predicción fallida o cancelada.' };
    }
    return { success: true, status: status === 'starting' ? 'starting' : 'processing', progress: data.logs ? estimateProgress(data.logs) : undefined };
  } catch (err: any) {
    return { success: false, status: 'unknown', error: err.message };
  }
}

/**
 * @summary Estimate progress from Replicate log text.
 * @description Looks for the last `NN%` token in the logs.
 *
 * @param logs - Log string.
 * @returns Progress ratio 0-1.
 */
function estimateProgress(logs: string): number {
  const matches = logs.match(/(\d+)%/g);
  if (!matches) return 0;
  const last = matches[matches.length - 1];
  const pct = parseInt(last.replace('%', ''), 10);
  return Number.isFinite(pct) ? pct / 100 : 0;
}

/**
 * @summary Generate a video using Replicate with polling.
 *
 * @param options - Generation options.
 * @param cfg - Normalized video config.
 * @returns Generation result.
 */
async function generateWithReplicate(
  options: GenerateVideoOptions,
  cfg: NormalizedVideoConfig
): Promise<GenerateVideoResult> {
  const create = await createReplicatePrediction(options.initialImagePath, options.finalImagePath, options.prompt || '', cfg);
  if (!create.success || !create.predictionId) {
    return { success: false, error: create.error };
  }

  // Poll for result
  const maxWait = 10 * 60 * 1000; // 10 minutes
  const interval = 5000;
  const start = Date.now();

  while (Date.now() - start < maxWait) {
    const status = await getReplicatePredictionStatus(create.predictionId, cfg.apiKey);
    if (status.status === 'succeeded' && status.resultUrl) {
      const { buffer, mimeType } = await downloadVideo(status.resultUrl);
      const saved = await saveGeneratedVideo(buffer, mimeType, options.slug || 'video');
      return { ...saved, predictionId: create.predictionId };
    }
    if (status.status === 'failed' || status.status === 'canceled') {
      return { success: false, error: status.error, predictionId: create.predictionId };
    }
    await sleep(interval);
  }

  return { success: false, error: 'Timeout esperando resultado de Replicate.', predictionId: create.predictionId };
}

// ===== Fal.ai =====

/**
 * @summary Generate a video using Fal.ai.
 *
 * @param options - Generation options.
 * @param cfg - Normalized video config.
 * @returns Generation result.
 */
async function generateWithFal(
  options: GenerateVideoOptions,
  cfg: NormalizedVideoConfig
): Promise<GenerateVideoResult> {
  if (!cfg.apiKey) {
    return { success: false, error: 'Falta API key de Fal.ai.' };
  }
  const model = cfg.model || 'fal-ai/luma-dream-machine/image-to-video';
  const initialImage = imageToBase64(options.initialImagePath);
  if (!initialImage) {
    return { success: false, error: 'No se pudo leer la imagen inicial.' };
  }

  try {
    const res = await fetch(`https://queue.fal.run/${model}`, {
      method: 'POST',
      headers: {
        'Authorization': `Key ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_url: initialImage.dataUrl,
        prompt: options.prompt || undefined,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `Fal HTTP ${res.status}: ${text}` };
    }

    const data: any = await res.json();
    const resultUrl = data.video?.url || data.output?.video?.url || data.video_url;
    if (!resultUrl) {
      return { success: false, error: 'Fal no devolvió URL de video.' };
    }

    const { buffer, mimeType } = await downloadVideo(resultUrl);
    return await saveGeneratedVideo(buffer, mimeType, options.slug || 'video');
  } catch (err: any) {
    return { success: false, error: `Fal error: ${err.message}` };
  }
}

// ===== Local ComfyUI =====

/**
 * @summary Generate a video using a local ComfyUI instance.
 * @description Submits a JSON workflow to `/prompt` and polls `/history` for the
 * output filename. A minimal default WAN/LTX workflow is provided when no custom
 * workflow is configured.
 *
 * @param options - Generation options.
 * @param cfg - Normalized video config.
 * @returns Generation result.
 */
async function generateWithComfyUI(
  options: GenerateVideoOptions,
  cfg: NormalizedVideoConfig
): Promise<GenerateVideoResult> {
  const endpoint = cfg.endpoint || 'http://127.0.0.1:8188';

  const ssrfError = await assertUrlAllowed(`${endpoint}/prompt`);
  if (ssrfError) {
    return { success: false, error: `ComfyUI error: ${ssrfError}` };
  }

  const initialImage = imageToBase64(options.initialImagePath);
  if (!initialImage) {
    return { success: false, error: 'No se pudo leer la imagen inicial.' };
  }

  // ComfyUI workflow: minimal WAN 2.1 / LTX demo workflow.
  // The user should provide a workflow JSON in cfg.model or endpoint config.
  // For simplicity we submit a generic prompt queue with an image input node.
  const workflow = cfg.model ? JSON.parse(cfg.model) : defaultComfyWorkflow(initialImage.dataUrl, options.prompt);

  try {
    const res = await fetch(`${endpoint}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `ComfyUI HTTP ${res.status}: ${text}` };
    }

    const data: any = await res.json();
    const promptId = data.prompt_id;
    if (!promptId) {
      return { success: false, error: 'ComfyUI no devolvió prompt_id.' };
    }

    const resultUrl = await pollComfyUIResult(endpoint, promptId);
    if (!resultUrl) {
      return { success: false, error: 'No se pudo obtener el video de ComfyUI.' };
    }

    const { buffer, mimeType } = await downloadVideo(resultUrl);
    return await saveGeneratedVideo(buffer, mimeType, options.slug || 'video');
  } catch (err: any) {
    return { success: false, error: `ComfyUI error: ${err.message}` };
  }
}

/**
 * @summary Minimal default ComfyUI workflow for image-to-video.
 *
 * @param imageDataUrl - Base64 data URL of the input image.
 * @param prompt - Optional motion prompt.
 * @returns ComfyUI workflow object.
 */
function defaultComfyWorkflow(imageDataUrl: string, prompt?: string): any {
  return {
    "1": {
      "inputs": {
        "image": imageDataUrl,
        "upload": "image"
      },
      "class_type": "LoadImage"
    },
    "2": {
      "inputs": {
        "text": prompt || "cinematic camera movement, high quality",
        "clip": ["3", 0]
      },
      "class_type": "CLIPTextEncode"
    },
    "3": {
      "inputs": {
        "ckpt_name": "wan_2.1_t2v_1.3B_fp16.safetensors"
      },
      "class_type": "CheckpointLoaderSimple"
    },
    "4": {
      "inputs": {
        "width": 512,
        "height": 512,
        "video_frames": 81,
        "motion_bucket_id": 127,
        "fps": 6,
        "augmentation_level": 0,
        "clip_vision": ["5", 0],
        "init_image": ["1", 0],
        "vae": ["3", 2]
      },
      "class_type": "SVD_img2vid_Conditioning"
    },
    "5": {
      "inputs": {
        "clip_name": "CLIPVision model"
      },
      "class_type": "CLIPVisionLoader"
    },
    "6": {
      "inputs": {
        "samples": ["7", 0],
        "vae": ["3", 2]
      },
      "class_type": "VAEDecode"
    },
    "7": {
      "inputs": {
        "seed": Math.floor(Math.random() * 1_000_000_000),
        "steps": 20,
        "cfg": 2.5,
        "sampler_name": "euler",
        "scheduler": "karras",
        "denoise": 1,
        "model": ["3", 0],
        "positive": ["2", 0],
        "negative": ["2", 0],
        "latent_image": ["4", 0]
      },
      "class_type": "KSampler"
    },
    "8": {
      "inputs": {
        "filename_prefix": "generated-video",
        "images": ["6", 0]
      },
      "class_type": "SaveImage"
    }
  };
}

/**
 * @summary Poll ComfyUI history until the output file is ready.
 *
 * @param endpoint - ComfyUI base URL.
 * @param promptId - ComfyUI prompt id.
 * @returns View URL for the generated video/image, or `null` on timeout/error.
 */
async function pollComfyUIResult(endpoint: string, promptId: string): Promise<string | null> {
  const ssrfError = await assertUrlAllowed(`${endpoint}/history/${promptId}`);
  if (ssrfError) {
    logger.error('[pollComfyUIResult] SSRF blocked:', ssrfError);
    return null;
  }

  const maxWait = 20 * 60 * 1000;
  const interval = 3000;
  const start = Date.now();

  while (Date.now() - start < maxWait) {
    try {
      const res = await fetch(`${endpoint}/history/${promptId}`);
      if (!res.ok) {
        await sleep(interval);
        continue;
      }
      const data: any = await res.json();
      const entry = data[promptId];
      if (entry && entry.outputs) {
        for (const nodeId of Object.keys(entry.outputs)) {
          const output = entry.outputs[nodeId];
          if (output.gifs && output.gifs[0]) {
            const filename = output.gifs[0].filename;
            const subfolder = output.gifs[0].subfolder || '';
            return `${endpoint}/view?filename=${encodeURIComponent(filename)}${subfolder ? `&subfolder=${encodeURIComponent(subfolder)}` : ''}`;
          }
          if (output.images && output.images[0]) {
            const filename = output.images[0].filename;
            const subfolder = output.images[0].subfolder || '';
            return `${endpoint}/view?filename=${encodeURIComponent(filename)}${subfolder ? `&subfolder=${encodeURIComponent(subfolder)}` : ''}`;
          }
        }
      }
      if (entry && entry.status && entry.status.status_str === 'error') {
        return null;
      }
    } catch {}
    await sleep(interval);
  }
  return null;
}

// ===== Runway =====

/**
 * @summary Generate a video using Runway.
 *
 * @param options - Generation options.
 * @param cfg - Normalized video config.
 * @returns Generation result.
 */
async function generateWithRunway(
  options: GenerateVideoOptions,
  cfg: NormalizedVideoConfig
): Promise<GenerateVideoResult> {
  if (!cfg.apiKey) {
    return { success: false, error: 'Falta API key de Runway.' };
  }
  const initialImage = imageToBase64(options.initialImagePath);
  if (!initialImage) {
    return { success: false, error: 'No se pudo leer la imagen inicial.' };
  }

  try {
    const res = await fetch('https://api.runwayml.com/v1/image-to-video', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        promptImage: initialImage.dataUrl,
        promptText: options.prompt || '',
        duration: options.duration || 4,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `Runway HTTP ${res.status}: ${text}` };
    }

    const data: any = await res.json();
    const resultUrl = data.url || data.video?.url;
    if (!resultUrl) {
      return { success: false, error: 'Runway no devolvió URL de video.' };
    }

    const { buffer, mimeType } = await downloadVideo(resultUrl);
    return await saveGeneratedVideo(buffer, mimeType, options.slug || 'video');
  } catch (err: any) {
    return { success: false, error: `Runway error: ${err.message}` };
  }
}

// ===== Public API =====

/**
 * @summary Main video generation entry point.
 * @description Normalizes config, builds the video prompt and dispatches to the
 * provider-specific generator.
 *
 * @param options - Generation options.
 * @returns Video generation result.
 *
 * @example
 * ```ts
 * const result = await generateVideo({
 *   initialImagePath: '/generated/hero.webp',
 *   prompt: 'Slow cinematic zoom',
 * });
 * ```
 */
export async function generateVideo(options: GenerateVideoOptions): Promise<GenerateVideoResult> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  const cfg = getVideoGenerationConfig(options.config);
  const enriched = {
    ...options,
    prompt: buildVideoPrompt(options.prompt),
  };

  switch (cfg.provider) {
    case 'replicate':
      return generateWithReplicate(enriched, cfg);
    case 'fal':
      return generateWithFal(enriched, cfg);
    case 'comfyui':
      return generateWithComfyUI(enriched, cfg);
    case 'runway':
      return generateWithRunway(enriched, cfg);
    default:
      return { success: false, error: `Provider de video no soportado: ${cfg.provider}` };
  }
}

/**
 * @summary Poll the status of an asynchronous video job.
 * @description Currently only Replicate predictions can be polled; other
 * providers return an unsupported error.
 *
 * @param predictionId - Prediction id to poll.
 * @param configId - Optional specific DB config.
 * @returns Current prediction status.
 */
export async function getVideoPredictionStatus(predictionId: string, configId?: number): Promise<VideoPredictionStatus> {
  const cfg = configId ? getVideoConfigById(configId) : getDefaultVideoConfig();
  if (!cfg) {
    return { success: false, status: 'unknown', error: 'No hay configuración de video.' };
  }
  const normalized = getVideoGenerationConfig(cfg);

  if (normalized.provider === 'replicate') {
    return getReplicatePredictionStatus(predictionId, normalized.apiKey);
  }

  return { success: false, status: 'unknown', error: 'Solo Replicate soporta polling de prediction_id.' };
}

/**
 * @summary Test a video configuration.
 * @description Provider-specific smoke test: Replicate validates the API key,
 * ComfyUI hits `/system_stats`, Fal hits the billing endpoint.
 *
 * @param configId - Database id of the video config to test.
 * @returns Test result.
 */
export async function testVideoConfig(configId: number): Promise<GenerateVideoResult> {
  const cfg = getVideoConfigById(configId);
  if (!cfg) {
    return { success: false, error: 'Configuración no encontrada' };
  }

  if (cfg.provider === 'replicate') {
    const normalized = getVideoGenerationConfig(cfg);
    if (!normalized.apiKey) {
      return { success: false, error: 'Falta API key de Replicate.' };
    }
    // Test by creating a minimal prediction and immediately cancelling
    try {
      const res = await fetch('https://api.replicate.com/v1/models', {
        headers: { 'Authorization': `Bearer ${normalized.apiKey}` },
      });
      if (!res.ok) {
        const text = await res.text();
        return { success: false, error: `Replicate HTTP ${res.status}: ${text}` };
      }
      return { success: true, error: undefined };
    } catch (err: any) {
      return { success: false, error: `Replicate error: ${err.message}` };
    }
  }

  if (cfg.provider === 'comfyui') {
    const normalized = getVideoGenerationConfig(cfg);
    const endpoint = `${normalized.endpoint || 'http://127.0.0.1:8188'}/system_stats`;

    const ssrfError = await assertUrlAllowed(endpoint);
    if (ssrfError) {
      return { success: false, error: `ComfyUI error: ${ssrfError}` };
    }

    try {
      const res = await fetch(endpoint);
      if (!res.ok) {
        return { success: false, error: `ComfyUI HTTP ${res.status}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: `ComfyUI error: ${err.message}` };
    }
  }

  if (cfg.provider === 'fal') {
    const normalized = getVideoGenerationConfig(cfg);
    if (!normalized.apiKey) {
      return { success: false, error: 'Falta API key de Fal.ai.' };
    }
    try {
      const res = await fetch('https://rest.alpha.fal.ai/billing/usage', {
        headers: { 'Authorization': `Key ${normalized.apiKey}` },
      });
      if (!res.ok) {
        const text = await res.text();
        return { success: false, error: `Fal HTTP ${res.status}: ${text}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: `Fal error: ${err.message}` };
    }
  }

  return { success: false, error: `Provider ${cfg.provider} no soporta test automático.` };
}

/**
 * @summary Options for mixing audio into a video.
 */
export interface MixAudioOptions {
  /** Loop the audio track for the duration of the video. */
  loop?: boolean;
  /** Audio fade-in duration in seconds. */
  fadeInSeconds?: number;
  /** Audio fade-out duration in seconds. */
  fadeOutSeconds?: number;
  /** Audio volume multiplier (default 0.8). */
  audioVolume?: number;
  /** Output directory; defaults to generated videos dir. */
  outputDir?: string;
}

/**
 * @summary Result of an audio mix operation.
 */
export interface MixAudioResult {
  /** Whether the mix succeeded. */
  success: boolean;
  /** Absolute output path. */
  path?: string;
  /** Public URL. */
  url?: string;
  /** Output filename. */
  filename?: string;
  /** Error message on failure. */
  error?: string;
}

/**
 * @summary Check whether ffmpeg is installed and available on PATH.
 *
 * @returns True when `ffmpeg -version` succeeds.
 */
export function isFfmpegAvailable(): boolean {
  try {
    execSync('ffmpeg -version', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * @summary Resolve a public path to an absolute filesystem path.
 *
 * @param publicPath - Public or relative path.
 * @returns Absolute path.
 */
function resolvePublicPath(publicPath: string): string {
  if (publicPath.startsWith('/generated/')) {
    return resolve(config.siteRoot, 'public', publicPath.replace(/^\//, ''));
  }
  if (publicPath.startsWith('public/')) {
    return resolve(config.siteRoot, publicPath);
  }
  if (publicPath.startsWith('/')) {
    return resolve(config.siteRoot, 'public', publicPath.replace(/^\//, ''));
  }
  return resolve(config.siteRoot, 'public', publicPath);
}

/**
 * @summary Mix an audio file into a video using ffmpeg.
 * @description Supports looping, volume and fade-in. The video codec is copied
 * while audio is re-encoded.
 *
 * @param videoPath - Public path to the video.
 * @param audioPath - Public path to the audio.
 * @param options - Mix options.
 * @returns Mix result.
 */
export function mixAudioWithVideo(videoPath: string, audioPath: string, options: MixAudioOptions = {}): MixAudioResult {
  if (!isFfmpegAvailable()) {
    notifyFfmpegMissing();
    return { success: false, error: 'ffmpeg no está instalado. Instalalo para habilitar el mix de audio.' };
  }

  const videoFile = resolvePublicPath(videoPath);
  const audioFile = resolvePublicPath(audioPath);

  const { existsSync } = require('fs');
  if (!existsSync(videoFile)) {
    return { success: false, error: 'No se encontró el archivo de video.' };
  }
  if (!existsSync(audioFile)) {
    return { success: false, error: 'No se encontró el archivo de audio.' };
  }

  const outputDir = options.outputDir ?? getGeneratedVideoDir();
  const safeSlug = sanitizeSlug(basename(videoFile).replace(/\.[^.]+$/, '') + '-mix');
  const timestamp = Date.now();
  const filename = `${safeSlug}-${timestamp}.mp4`;
  const outputPath = join(outputDir, filename);
  const urlBase = outputDir === getFinalVideoDir() ? '/generated/videos/final' : '/generated/videos';

  const loopFlag = options.loop !== false ? '-stream_loop -1' : '';
  const volume = options.audioVolume ?? 0.8;
  const fadeIn = options.fadeInSeconds ?? 0;

  let audioFilter = `volume=${volume}`;
  if (fadeIn > 0) audioFilter += `,afade=t=in:ss=0:d=${fadeIn}`;

  // Argument array, no shell.
  const muxArgs = ['-y', '-i', videoFile, ...(loopFlag ? loopFlag.split(' ') : []), '-i', audioFile, '-c:v', 'copy', '-af', audioFilter, '-shortest', outputPath];

  try {
    execFileSync('ffmpeg', muxArgs, { stdio: 'pipe', timeout: 120000 });
    const url = `${urlBase}/${filename}`;
    return { success: true, path: outputPath, url, filename };
  } catch (err: any) {
    logger.error('[mixAudioWithVideo] ffmpeg error:', err.message);
    return { success: false, error: `Error al mezclar audio: ${err.message}` };
  }
}

/**
 * @summary Result of the full video post-production render.
 */
export interface VideoPostProductionResult {
  /** Whether the final video rendered. */
  success: boolean;
  /** Absolute output path. */
  path?: string;
  /** Public URL. */
  url?: string;
  /** Output filename. */
  filename?: string;
  /** Error message on failure. */
  error?: string;
}

/**
 * @summary Video width/height pair.
 */
export interface VideoDimensions {
  width: number;
  height: number;
}

/**
 * @summary Return (and create if needed) the final videos directory.
 *
 * @returns Absolute path to `public/generated/videos/final`.
 */
function getFinalVideoDir(): string {
  const dir = resolve(config.siteRoot, 'public/generated/videos/final');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * @summary Parse text overlays from a video project record.
 *
 * @param project - Video project record.
 * @returns Array of text overlays or empty array on parse error.
 */
function parseTextOverlaysFromProject(project: VideoProject): TextOverlay[] {
  try {
    const parsed = JSON.parse(project.text_overlays || '[]');
    if (Array.isArray(parsed)) return parsed as TextOverlay[];
  } catch (e: any) {
    logger.warn('[video-post] text_overlays inválido:', e.message);
  }
  return [];
}

/**
 * @summary Get the pixel dimensions of a video file using ffprobe.
 *
 * @param videoPath - Path to the video file.
 * @returns Dimensions or `null` if unavailable.
 */
export function getVideoDimensions(videoPath: string): VideoDimensions | null {
  if (!isFfmpegAvailable()) return null;
  try {
    const output = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', videoPath], { stdio: 'pipe', timeout: 30000 });
    const [width, height] = output.toString().trim().split('x').map(Number);
    if (Number.isFinite(width) && Number.isFinite(height)) {
      return { width, height };
    }
  } catch (err: any) {
    logger.error('[video-post] ffprobe error:', err.message);
  }
  return null;
}

/**
 * @summary Wrap text into lines that fit a maximum canvas width.
 *
 * @param ctx - Canvas 2D context.
 * @param text - Text to wrap.
 * @param maxWidth - Maximum line width in pixels.
 * @returns Array of wrapped lines.
 */
function wrapText(ctx: any, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    const metrics = ctx.measureText(test);
    if (metrics.width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * @summary Render a branding overlay PNG for a video.
 * @description Draws a semi-transparent bottom bar, accent line, logo and brand
 * text (slogan + company data) on a transparent canvas sized to the video.
 *
 * @param width - Canvas/video width.
 * @param height - Canvas/video height.
 * @param outputPath - Where to write the PNG.
 * @returns Success flag and optional error.
 */
export async function renderBrandingOverlay(
  width: number,
  height: number,
  outputPath: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const brand = getBrand();
    const canvas = Canvas.createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    // Fondo transparente
    ctx.clearRect(0, 0, width, height);

    const padding = Math.round(Math.min(width, height) * 0.03);
    const barHeight = Math.round(height * 0.22);
    const barY = height - barHeight;
    const overlayOpacity = 0.72;

    // Barra inferior semitransparente
    ctx.fillStyle = `rgba(0, 8, 26, ${overlayOpacity})`;
    ctx.fillRect(0, barY, width, barHeight);

    // Línea de acento
    ctx.fillStyle = brand.accent_color || '#00f0ff';
    ctx.fillRect(0, barY, width, Math.max(2, Math.round(height * 0.005)));

    // Logo
    const logoPath = brand.logo_path ? resolve(config.siteRoot, brand.logo_path.replace(/^\//, '')) : '';
    let logoWidth = 0;
    let logoHeight = 0;
    const maxLogoWidth = Math.round(width * 0.28);
    const maxLogoHeight = Math.round(barHeight * 0.45);

    if (logoPath && existsSync(logoPath)) {
      const logo = await Canvas.loadImage(logoPath);
      const ratio = Math.min(maxLogoWidth / logo.width, maxLogoHeight / logo.height, 1);
      logoWidth = logo.width * ratio;
      logoHeight = logo.height * ratio;
      const logoX = padding;
      const logoY = barY + (barHeight - logoHeight) / 2;
      ctx.drawImage(logo, logoX, logoY, logoWidth, logoHeight);
    }

    const fontSize = Math.max(14, Math.round(height * 0.025));
    const smallFontSize = Math.max(11, Math.round(height * 0.018));
    ctx.textBaseline = 'top';

    const textX = padding + logoWidth + padding;
    const textMaxWidth = width - textX - padding;

    // Slogan
    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.fillStyle = brand.text_color || '#f8fafc';
    const sloganLines = wrapText(ctx, brand.slogan || '', textMaxWidth);
    let currentY = barY + padding;
    for (const line of sloganLines) {
      ctx.fillText(line, textX, currentY);
      currentY += fontSize * 1.3;
    }

    // Datos de empresa
    ctx.font = `${smallFontSize}px sans-serif`;
    ctx.fillStyle = brand.accent_color || '#00f0ff';
    const dataLines = wrapText(ctx, brand.company_data || '', textMaxWidth);
    currentY += padding / 2;
    for (const line of dataLines) {
      ctx.fillText(line, textX, currentY);
      currentY += smallFontSize * 1.3;
    }

    const pngBuffer = await canvas.encode('png');
    mkdirSync(dirname(outputPath), { recursive: true });
    await Bun.write(outputPath, pngBuffer);

    return { success: true };
  } catch (err: any) {
    logger.error('[video-post] Error renderizando branding:', err.message);
    return { success: false, error: `Error renderizando branding: ${err.message}` };
  }
}

/**
 * @summary Escape text for ffmpeg drawtext filter syntax.
 *
 * @param text - Raw text.
 * @returns Escaped text.
 */
function escapeDrawtext(text: string): string {
  // Escapear caracteres reservados por ffmpeg filter syntax (: y \)
  return text.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/\n/g, '\\n');
}

/**
 * @summary Find a TrueType font file on the system or in the project.
 *
 * @param fontFamily - Font family name.
 * @returns Absolute font path or `undefined`.
 */
function findFontFile(fontFamily?: string): string | undefined {
  if (!fontFamily || fontFamily === 'sans-serif') return undefined;
  const candidates = [
    `/usr/share/fonts/truetype/${fontFamily.toLowerCase()}/${fontFamily}.ttf`,
    `/usr/share/fonts/TTF/${fontFamily}.ttf`,
    `/usr/share/fonts/${fontFamily}.ttf`,
    `/usr/share/fonts/truetype/${fontFamily}.ttf`,
    resolve(config.siteRoot, 'public/fonts', `${fontFamily}.ttf`),
    resolve(config.siteRoot, 'public/static/fonts', `${fontFamily}.ttf`),
  ];
  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  return undefined;
}

/**
 * @summary Build an ffmpeg filter_complex for text overlays.
 * @description Supports `fade`, `slide-up`, `typewriter` and default static
 * overlays. Each overlay becomes one or more chained drawtext filters.
 *
 * @param overlays - Text overlays to render.
 * @param width - Video width.
 * @param height - Video height.
 * @param inputLabel - Initial filter input label.
 * @returns Filter complex string and final output label.
 */
function buildTextOverlayFilters(
  overlays: TextOverlay[],
  width: number,
  height: number,
  inputLabel: string
): { filterComplex: string; outputLabel: string } {
  const lines: string[] = [];
  let currentInput = inputLabel;
  let outputLabel = inputLabel;

  for (let i = 0; i < overlays.length; i++) {
    const overlay = overlays[i];
    const start = Math.max(0, overlay.startTime || 0);
    const duration = Math.max(0.1, overlay.duration || 1);
    const end = start + duration;
    const x = Math.max(0, overlay.x || 0);
    const y = Math.max(0, overlay.y || 0);
    const fontSize = Math.max(8, overlay.fontSize || 32);
    const color = overlay.color || '#ffffff';
    const fontFile = findFontFile(overlay.fontFamily);

    const escapedText = escapeDrawtext(String(overlay.text || ''));
    const fontFileArg = fontFile ? `fontfile=${fontFile}:` : '';

    const nextLabel = `v_text_${i}`;

    switch (overlay.animation) {
      case 'fade': {
        const fadeDuration = Math.min(0.3, duration / 3);
        const alpha = `if(lt(t,${start}),0,if(lt(t,${start + fadeDuration}),(t-${start})/${fadeDuration},if(lt(t,${end - fadeDuration}),1,if(lt(t,${end}),(${end}-t)/${fadeDuration},0))))`;
        lines.push(`[${currentInput}]drawtext=${fontFileArg}text='${escapedText}':x=${x}:y=${y}:fontsize=${fontSize}:fontcolor='${color}':alpha='${alpha}':enable='between(t\\,${start}\\,${end})'[${nextLabel}]`);
        break;
      }
      case 'slide-up': {
        const slideDuration = Math.min(0.5, duration / 3);
        const offset = Math.round(fontSize * 1.5);
        const yExpr = `if(lt(t,${start + slideDuration}),${y + offset}-((t-${start})/${slideDuration})*${offset},${y})`;
        const alpha = `if(lt(t,${start + slideDuration}),(t-${start})/${slideDuration},if(lt(t,${end - 0.3}),1,if(lt(t,${end}),(${end}-t)/0.3,0)))`;
        lines.push(`[${currentInput}]drawtext=${fontFileArg}text='${escapedText}':x=${x}:y='${yExpr}':fontsize=${fontSize}:fontcolor='${color}':alpha='${alpha}':enable='between(t\\,${start}\\,${end})'[${nextLabel}]`);
        break;
      }
      case 'typewriter': {
        // Revelar caracteres progresivamente: un filtro por prefijo
        const text = String(overlay.text || '');
        const charDuration = duration / Math.max(1, text.length);
        let typeInput = currentInput;
        for (let j = 1; j <= text.length; j++) {
          const prefix = escapeDrawtext(text.slice(0, j));
          const charStart = start + (j - 1) * charDuration;
          const typeLabel = j === text.length ? nextLabel : `v_text_${i}_c${j}`;
          const alpha = j === text.length ? `:alpha='if(lt(t,${end - 0.3}),1,if(lt(t,${end}),(${end}-t)/0.3,0))'` : '';
          lines.push(`[${typeInput}]drawtext=${fontFileArg}text='${prefix}':x=${x}:y=${y}:fontsize=${fontSize}:fontcolor='${color}'${alpha}:enable='between(t\\,${charStart}\\,${end})'[${typeLabel}]`);
          typeInput = typeLabel;
        }
        if (text.length === 0) {
          lines.push(`[${currentInput}]copy[${nextLabel}]`);
        }
        break;
      }
      default: {
        lines.push(`[${currentInput}]drawtext=${fontFileArg}text='${escapedText}':x=${x}:y=${y}:fontsize=${fontSize}:fontcolor='${color}':enable='between(t\\,${start}\\,${end})'[${nextLabel}]`);
      }
    }

    currentInput = nextLabel;
    outputLabel = nextLabel;
  }

  // Asegurar formato de salida compatible
  const finalLabel = 'vout';
  lines.push(`[${outputLabel}]format=yuv420p[${finalLabel}]`);

  return { filterComplex: lines.join(';\n'), outputLabel: finalLabel };
}

/**
 * @summary Render the final post-produced video for a project.
 * @description Validates prerequisites, renders the branding overlay, builds
 * text-overlay filters, mixes an optional audio job and runs ffmpeg to produce
 * `public/generated/videos/final/<slug>-<timestamp>.mp4`.
 *
 * @param project - Video project record with overlays, branding flag and job ids.
 * @returns Post-production result.
 */
export async function applyVideoPostProduction(project: VideoProject): Promise<VideoPostProductionResult> {
  if (!isFfmpegAvailable()) {
    notifyFfmpegMissing();
    return { success: false, error: 'ffmpeg no está instalado. Instalalo para habilitar la post-producción de video.' };
  }

  const videoJob = getVideoJob(project.video_job_id);
  if (!videoJob) {
    return { success: false, error: 'No se encontró el video job asociado.' };
  }
  if (!videoJob.result_url) {
    return { success: false, error: 'El video job aún no tiene un resultado.' };
  }

  const videoFile = resolvePublicPath(videoJob.result_url);
  if (!existsSync(videoFile)) {
    return { success: false, error: 'No se encontró el archivo de video generado.' };
  }

  const dimensions = getVideoDimensions(videoFile);
  if (!dimensions) {
    return { success: false, error: 'No se pudieron obtener las dimensiones del video.' };
  }

  const overlays = parseTextOverlaysFromProject(project);
  const hasBranding = project.branding_enabled === 1;
  const audioJob = project.audio_job_id ? getAudioJob(project.audio_job_id) : undefined;
  const hasAudioJob = !!audioJob && audioJob.status === 'succeeded' && audioJob.audio_url;

  const finalDir = getFinalVideoDir();
  const safeSlug = sanitizeSlug(project.name || 'video-project');
  const timestamp = Date.now();
  const filename = `${safeSlug}-${timestamp}.mp4`;
  const outputPath = join(finalDir, filename);

  // Renderizar overlay de branding si corresponde
  let overlayPath: string | undefined;
  if (hasBranding) {
    overlayPath = join(finalDir, `.branding-${timestamp}.png`);
    const branding = await renderBrandingOverlay(dimensions.width, dimensions.height, overlayPath);
    if (!branding.success) {
      return { success: false, error: branding.error };
    }
  }

  // Construir lista de inputs
  const inputArgs: string[] = ['-i', videoFile];
  if (overlayPath) inputArgs.push('-i', overlayPath);
  if (hasAudioJob && audioJob?.audio_url) inputArgs.push('-i', resolvePublicPath(audioJob.audio_url));

  // Construir filter_complex
  const filterParts: string[] = [];
  let videoInputLabel = '0:v';

  if (overlayPath) {
    const brandedLabel = 'v_branded';
    filterParts.push(`[0:v][1:v]overlay=0:0:format=auto[${brandedLabel}]`);
    videoInputLabel = brandedLabel;
  }

  const textFilters = buildTextOverlayFilters(overlays, dimensions.width, dimensions.height, videoInputLabel);
  filterParts.push(textFilters.filterComplex);

  const filterComplexString = filterParts.join(';\n');
  const filterScriptPath = join(finalDir, `.filters-${timestamp}.txt`);
  writeFileSync(filterScriptPath, filterComplexString);

  const audioInputIndex = overlayPath ? 2 : 1;
  const mapArgs: string[] = ['-map', `[${textFilters.outputLabel}]`];

  if (hasAudioJob) {
    mapArgs.push('-map', `${audioInputIndex}:a`);
  } else {
    mapArgs.push('-map', '0:a?');
  }

  const audioArgs: string[] = [];
  if (hasAudioJob) {
    audioArgs.push('-c:a', 'aac', '-af', 'volume=0.8,afade=t=in:ss=0:d=0.5', '-shortest');
  } else {
    audioArgs.push('-c:a', 'copy');
  }

  const cmd = ['ffmpeg', '-y', ...inputArgs, '-filter_complex_script', filterScriptPath, ...mapArgs, '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', ...audioArgs, outputPath];

  try {
    execFileSync(cmd[0]!, cmd.slice(1), { stdio: 'pipe', timeout: 300000 });
    try { rmSync(filterScriptPath); } catch {}
    try { if (overlayPath) rmSync(overlayPath); } catch {}
    const url = `/generated/videos/final/${filename}`;
    return { success: true, path: outputPath, url, filename };
  } catch (err: any) {
    logger.error('[video-post] ffmpeg error:', err.message);
    try { rmSync(filterScriptPath); } catch {}
    try { if (overlayPath) rmSync(overlayPath); } catch {}
    return { success: false, error: `Error al renderizar post-producción: ${err.message}` };
  }
}
