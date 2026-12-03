import { assertAgentEnabled } from './agent-killswitch';
/**
 * Workflow completo de generación de video.
 *
 * Orquesta:
 *  - obtención de imagen inicial (ya resuelta por el endpoint) y final opcional
 *  - creación del video job
 *  - generación de video con Replicate / ComfyUI / Fal / Runway (con fallback)
 *  - generación opcional de audio
 *  - creación del video_project con text overlays, audio y branding
 *  - post-producción con ffmpeg (overlays + branding + audio)
 *  - registro del output final en public/generated/videos/ y video_projects
 */

import { mkdirSync, existsSync, writeFileSync, rmSync } from 'fs';
import { resolve, join, dirname } from 'path';
import { execFileSync } from 'child_process';
import * as Canvas from '@napi-rs/canvas';
import { config } from './config';
import { logger } from './logger';
import { getBrand } from './brand';
import {
  createVideoJob,
  updateVideoJob,
  createVideoProject,
  updateVideoProject,
  createAudioJob,
  updateAudioJob,
  getVideoJob,
  getVideoProject,
  getVideoConfigById,
  getDefaultVideoConfig,
  getActiveVideoConfigs,
  getAudioConfigById,
  getDefaultAudioConfig,
  createAssetRelation,
  registerGeneratedMediaAsset,
  type TextOverlay,
  type VideoProject,
  type VideoJob,
} from './db';
import { generateAudio } from './audio-generation';
import { generateImage, buildImagePromptFromUserPrompt } from './image-generation';
import { notifyFfmpegMissing } from './media-settings';
import {
  generateVideo,
  applyVideoPostProduction,
  mixAudioWithVideo,
  isFfmpegAvailable,
  buildVideoPrompt,
  getVideoGenerationConfig,
  type GenerateVideoOptions,
  type GenerateVideoResult,
  type VideoProvider,
} from './video';

export * from './video';

export interface VideoWorkflowInput {
  userId: number;
  projectName: string;
  initialImagePath: string;
  finalImagePath?: string;
  motionPrompt?: string;
  style?: string;
  duration?: number;
  videoConfigId?: number;
  audioSource: 'none' | 'existing' | 'generate';
  audioJobId?: number;
  audioConfigId?: number;
  audioPrompt?: string;
  audioDuration?: number;
  textOverlays: TextOverlay[];
  brandingEnabled: boolean;
  slug?: string;
  /** Borrador asociado al video, si existe. */
  draftId?: number;
  /** Modo test: genera un video dummy sin llamar a APIs externas. */
  mock?: boolean;
}

export interface VideoWorkflowResult {
  success: boolean;
  videoJobId?: number;
  videoProjectId?: number;
  rawVideoUrl?: string;
  finalVideoUrl?: string;
  error?: string;
}

function sanitizeSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
}

function getGeneratedVideoDir(): string {
  const dir = resolve(config.siteRoot, 'public/generated/videos');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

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
 * Genera una imagen a partir de un prompt y devuelve su path público.
 */
export async function generateReferenceImage(prompt: string, slug?: string): Promise<{ success: boolean; path?: string; error?: string }> {
  const finalPrompt = buildImagePromptFromUserPrompt(prompt, 'blog');
  const result = await generateImage({ prompt: finalPrompt, slug: slug || 'video-ref', network: 'blog' });
  if (!result.success || !result.path) {
    return { success: false, error: result.error || 'No se pudo generar la imagen.' };
  }
  return { success: true, path: result.path };
}

/**
 * Genera un video dummy en modo test (sin APIs externas).
 */
async function generateMockVideo(options: GenerateVideoOptions): Promise<GenerateVideoResult> {
  if (!isFfmpegAvailable()) {
    notifyFfmpegMissing();
    return { success: false, error: 'ffmpeg no está instalado. Instalalo para el modo test de video.' };
  }
  const safeSlug = sanitizeSlug(options.slug || 'video');
  const timestamp = Date.now();
  const filename = `${safeSlug}-mock-${timestamp}.mp4`;
  const dir = getGeneratedVideoDir();
  const outputPath = join(dir, filename);

  const duration = Math.max(1, Math.min(options.duration || 3, 30));
  const initialFile = options.initialImagePath ? resolvePublicPath(options.initialImagePath) : '';

  try {
    // Argument arrays, no shell: paths can never be interpreted as shell syntax.
    let args: string[];
    if (initialFile && existsSync(initialFile)) {
      const loopSeconds = Math.max(1, duration);
      args = ['-y', '-loop', '1', '-i', initialFile, '-c:v', 'libx264', '-t', String(loopSeconds), '-pix_fmt', 'yuv420p', '-r', '24', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', outputPath];
    } else {
      args = ['-y', '-f', 'lavfi', '-i', `testsrc=duration=${duration}:size=640x480:rate=24`, '-pix_fmt', 'yuv420p', outputPath];
    }
    execFileSync('ffmpeg', args, { stdio: 'pipe', timeout: 120000 });
    const url = `/generated/videos/${filename}`;
    return { success: true, path: url, url, filename };
  } catch (err: any) {
    logger.error('[video-generation] mock error:', err.message);
    return { success: false, error: `Mock video error: ${err.message}` };
  }
}

/**
 * Intenta generar video con la configuración preferida; si falla, itera por
 * configuraciones activas (fallback).
 */
export async function generateVideoWithFallback(options: GenerateVideoOptions): Promise<GenerateVideoResult> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  const preferred = options.config;
  const configs = preferred
    ? [preferred, ...getActiveVideoConfigs().filter((c) => c.id !== preferred.id)]
    : getActiveVideoConfigs();

  let lastError = 'No hay configuraciones de video activas.';
  for (const cfg of configs) {
    const result = await generateVideo({ ...options, config: cfg });
    if (result.success && result.url) {
      return result;
    }
    lastError = result.error || `Provider ${cfg.provider} falló.`;
    logger.warn('[video-generation] Fallback intentado:', cfg.provider, lastError);
  }
  return { success: false, error: lastError };
}

/**
 * Genera un audio job en background para el proyecto de video.
 */
export async function createAndGenerateAudioJob(options: {
  userId: number;
  prompt?: string;
  duration?: number;
  audioConfigId?: number;
  slug?: string;
  videoProjectId?: number;
}): Promise<{ jobId?: number; error?: string }> {
  const cfg = options.audioConfigId ? getAudioConfigById(options.audioConfigId) : getDefaultAudioConfig();
  if (!cfg) {
    return { error: 'No hay configuración de audio activa.' };
  }

  const job = createAudioJob(
    null,
    null,
    options.videoProjectId ?? null,
    cfg.id,
    cfg.provider,
    options.prompt || `Audio para video ${options.slug || ''}`,
    { audio_type: 'music', duration: options.duration || 10, created_by: String(options.userId) }
  );

  (async () => {
    try {
      updateAudioJob(job.id, { status: 'processing' });
      const result = await generateAudio(
        {
          prompt: options.prompt,
          duration: options.duration,
          jobId: job.id,
          slug: options.slug,
        },
        cfg
      );
      if (!result.success) {
        updateAudioJob(job.id, { status: 'failed', error: result.error || 'Error desconocido' });
      } else if (result.url) {
        const audioAsset = registerGeneratedMediaAsset(result.url, 'sound', `Audio para video: ${options.slug || options.videoProjectId}`, 'generated');
        if (audioAsset) {
          createAssetRelation('audio_job', job.id, 'media_asset', audioAsset.id, 'generated_from');
          if (options.videoProjectId) {
            createAssetRelation('video_project', options.videoProjectId, 'media_asset', audioAsset.id, 'used_in');
          }
        }
      }
    } catch (err: any) {
      updateAudioJob(job.id, { status: 'failed', error: err.message });
    }
  })();

  return { jobId: job.id };
}

/**
 * Espera a que un audio job termine (polling ligero).
 */
export async function waitForAudioJob(jobId: number, timeoutMs = 120000, intervalMs = 1000): Promise<{ success: boolean; audioUrl?: string | null; error?: string | null }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { getAudioJob } = await import('./db');
    const job = getAudioJob(jobId);
    if (!job) return { success: false, error: 'Job no encontrado.' };
    if (job.status === 'succeeded') return { success: true, audioUrl: job.audio_url };
    if (job.status === 'failed' || job.status === 'canceled') return { success: false, error: job.error || 'Audio fallido.' };
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return { success: false, error: 'Timeout esperando audio.' };
}

/**
 * Ejecuta el workflow completo de video en background.
 *
 * 1. Crea video job.
 * 2. Genera video raw (con fallback de providers).
 * 3. Genera audio si se solicitó.
 * 4. Crea video_project con overlays + branding + audio.
 * 5. Renderiza post-producción si aplica.
 */
export async function runVideoGenerationWorkflow(input: VideoWorkflowInput): Promise<VideoWorkflowResult> {
  const slug = sanitizeSlug(input.slug || input.projectName || 'video');
  const duration = input.duration && Number.isFinite(input.duration) ? input.duration : undefined;

  const fullMotionPrompt = input.motionPrompt && input.style && input.style !== 'none'
    ? `Estilo: ${input.style}. ${input.motionPrompt}`
    : input.motionPrompt;

  // 1. Crear video job y project inmediatamente para que el usuario pueda ver progreso
  const job = createVideoJob(input.userId, {
    initial_image: input.initialImagePath,
    final_image: input.finalImagePath,
    prompt: fullMotionPrompt,
    style: input.style,
    duration,
    audio_source: input.audioSource,
    audio_job_id: input.audioJobId,
    audio_config_id: input.audioConfigId,
    audio_prompt: input.audioPrompt,
    text_overlays: input.textOverlays,
    branding_enabled: input.brandingEnabled,
  }, duration);

  const needsPostProduction =
    input.textOverlays.length > 0 ||
    input.brandingEnabled ||
    (input.audioJobId && input.audioSource === 'existing') ||
    (input.audioSource === 'generate' && input.audioConfigId);

  const project = createVideoProject({
    name: input.projectName,
    videoJobId: job.id,
    initialImagePath: input.initialImagePath,
    finalImagePath: input.finalImagePath,
    textOverlays: input.textOverlays,
    audioJobId: input.audioJobId ?? null,
    brandingEnabled: input.brandingEnabled,
    outputPath: null,
    status: needsPostProduction ? 'rendering' : 'draft',
  });

  // Helper para marcar error en job + project
  const failWorkflow = (error: string): VideoWorkflowResult => {
    updateVideoJob(job.id, { status: 'error', errorMessage: error });
    updateVideoProject(project.id, { status: 'error' });
    return { success: false, videoJobId: job.id, videoProjectId: project.id, error };
  };

  // 2. Generar video
  updateVideoJob(job.id, { status: 'running' });

  const videoOptions: GenerateVideoOptions = {
    initialImagePath: input.initialImagePath,
    finalImagePath: input.finalImagePath,
    prompt: fullMotionPrompt,
    config: input.videoConfigId ? getVideoConfigById(input.videoConfigId) : getDefaultVideoConfig(),
    slug,
    duration,
  };

  const videoResult = input.mock ? await generateMockVideo(videoOptions) : await generateVideoWithFallback(videoOptions);

  if (!videoResult.success || !videoResult.url) {
    return failWorkflow(videoResult.error || 'No se pudo generar el video.');
  }

  updateVideoJob(job.id, { status: 'completed', resultUrl: videoResult.url });

  // 3. Audio: si se pidió generar uno nuevo, esperar a que termine
  let audioJobId: number | null = input.audioJobId ?? null;
  if (input.audioSource === 'generate' && input.audioConfigId) {
    const audioJob = await createAndGenerateAudioJob({
      userId: input.userId,
      prompt: input.audioPrompt,
      duration: input.audioDuration ?? duration,
      audioConfigId: input.audioConfigId,
      slug,
      videoProjectId: project.id,
    });
    if (audioJob.jobId) {
      audioJobId = audioJob.jobId;
      updateVideoProject(project.id, { audioJobId });
      // Mezclar audio con video raw tan pronto como esté listo
      const audioReady = await waitForAudioJob(audioJob.jobId, 300000, 2000);
      if (audioReady.success && audioReady.audioUrl) {
        const mixed = mixAudioWithVideo(videoResult.url, audioReady.audioUrl, { loop: true, audioVolume: 0.6, fadeInSeconds: 0.5 });
        if (mixed.success && mixed.url) {
          updateVideoJob(job.id, { resultUrl: mixed.url });
          videoResult.url = mixed.url;
        }
      }
    }
  }

  // 4. Post-producción automática si aplica
  if (needsPostProduction) {
    if (!isFfmpegAvailable()) {
      notifyFfmpegMissing();
      return failWorkflow('ffmpeg no está instalado. No se pudo aplicar post-producción.');
    }

    updateVideoProject(project.id, { status: 'rendering' });
    const freshProject = getVideoProject(project.id);
    if (!freshProject) {
      return failWorkflow('No se pudo recargar el proyecto.');
    }

    const postResult = await applyVideoPostProduction(freshProject);
    if (postResult.success && postResult.url) {
      updateVideoProject(project.id, { status: 'completed', outputPath: postResult.url });
      linkVideoAssets(input, project, job, postResult.url);
      return {
        success: true,
        videoJobId: job.id,
        videoProjectId: project.id,
        rawVideoUrl: videoResult.url,
        finalVideoUrl: postResult.url,
      };
    } else {
      return failWorkflow(postResult.error || 'Error en post-producción.');
    }
  }

  // Sin post-producción, el raw es el final
  updateVideoProject(project.id, { status: 'completed', outputPath: videoResult.url });
  linkVideoAssets(input, project, job, videoResult.url);
  return {
    success: true,
    videoJobId: job.id,
    videoProjectId: project.id,
    rawVideoUrl: videoResult.url,
    finalVideoUrl: videoResult.url,
  };
}

function linkVideoAssets(
  input: VideoWorkflowInput,
  project: VideoProject,
  job: VideoJob,
  outputUrl: string
) {
  try {
    if (input.draftId) {
      createAssetRelation('draft', input.draftId, 'video_project', project.id, 'generated_from');
    }
    if (input.initialImagePath) {
      const asset = registerGeneratedMediaAsset(input.initialImagePath, 'image', `Imagen inicial de video: ${input.projectName}`, 'generated');
      if (asset) {
        createAssetRelation('video_project', project.id, 'media_asset', asset.id, 'used_in');
      }
    }
    if (input.finalImagePath) {
      const asset = registerGeneratedMediaAsset(input.finalImagePath, 'image', `Imagen final de video: ${input.projectName}`, 'generated');
      if (asset) {
        createAssetRelation('video_project', project.id, 'media_asset', asset.id, 'used_in');
      }
    }
    const videoAsset = registerGeneratedMediaAsset(outputUrl, 'video', `Video generado: ${input.projectName}`, 'generated');
    if (videoAsset) {
      createAssetRelation('video_project', project.id, 'media_asset', videoAsset.id, 'generated_from');
      createAssetRelation('video_job', job.id, 'media_asset', videoAsset.id, 'generated_from');
    }
  } catch (err: any) {
    logger.warn('[video-generation] No se pudieron vincular assets:', err.message);
  }
}

/**
 * Parsea text overlays desde un body de formulario indexado.
 */
export function parseTextOverlaysFromBody(body: Record<string, unknown>): TextOverlay[] {
  const overlays: TextOverlay[] = [];
  let i = 0;
  while (body[`overlay_text_${i}`] !== undefined) {
    overlays.push({
      text: String(body[`overlay_text_${i}`] || ''),
      startTime: parseFloat(String(body[`overlay_start_${i}`] || '0')),
      duration: parseFloat(String(body[`overlay_duration_${i}`] || '3')),
      x: parseInt(String(body[`overlay_x_${i}`] || '0'), 10),
      y: parseInt(String(body[`overlay_y_${i}`] || '0'), 10),
      fontSize: parseInt(String(body[`overlay_font_size_${i}`] || '48'), 10),
      color: String(body[`overlay_color_${i}`] || '#ffffff'),
      animation: String(body[`overlay_animation_${i}`] || 'none') as TextOverlay['animation'],
      fontFamily: String(body[`overlay_font_family_${i}`] || 'sans-serif'),
    });
    i++;
  }
  return overlays;
}

/**
 * Renderiza un frame de branding sobre un canvas transparente.
 * Wrapper público para usar desde tests u otros módulos.
 */
export async function renderBrandingFrame(width: number, height: number): Promise<{ success: boolean; buffer?: Buffer; error?: string }> {
  try {
    const brand = getBrand();
    const canvas = Canvas.createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);

    const padding = Math.round(Math.min(width, height) * 0.03);
    const barHeight = Math.round(height * 0.22);
    const barY = height - barHeight;

    ctx.fillStyle = 'rgba(0, 8, 26, 0.72)';
    ctx.fillRect(0, barY, width, barHeight);

    ctx.fillStyle = brand.accent_color || '#00f0ff';
    ctx.fillRect(0, barY, width, Math.max(2, Math.round(height * 0.005)));

    const logoPath = brand.logo_path ? resolve(config.siteRoot, brand.logo_path.replace(/^\//, '')) : '';
    let logoWidth = 0;
    if (logoPath && existsSync(logoPath)) {
      const logo = await Canvas.loadImage(logoPath);
      const maxLogoWidth = Math.round(width * 0.28);
      const maxLogoHeight = Math.round(barHeight * 0.45);
      const ratio = Math.min(maxLogoWidth / logo.width, maxLogoHeight / logo.height, 1);
      logoWidth = logo.width * ratio;
      const logoHeight = logo.height * ratio;
      ctx.drawImage(logo, padding, barY + (barHeight - logoHeight) / 2, logoWidth, logoHeight);
    }

    const fontSize = Math.max(14, Math.round(height * 0.025));
    const smallFontSize = Math.max(11, Math.round(height * 0.018));
    ctx.textBaseline = 'top';
    const textX = padding + logoWidth + padding;
    const textMaxWidth = width - textX - padding;

    function wrapText(text: string, maxWidth: number): string[] {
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

    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.fillStyle = brand.text_color || '#f8fafc';
    let currentY = barY + padding;
    for (const line of wrapText(brand.slogan || '', textMaxWidth)) {
      ctx.fillText(line, textX, currentY);
      currentY += fontSize * 1.3;
    }

    ctx.font = `${smallFontSize}px sans-serif`;
    ctx.fillStyle = brand.accent_color || '#00f0ff';
    currentY += padding / 2;
    for (const line of wrapText(brand.company_data || '', textMaxWidth)) {
      ctx.fillText(line, textX, currentY);
      currentY += smallFontSize * 1.3;
    }

    const pngBuffer = await canvas.encode('png');
    return { success: true, buffer: Buffer.from(pngBuffer) };
  } catch (err: any) {
    logger.error('[video-generation] branding frame error:', err.message);
    return { success: false, error: err.message };
  }
}
