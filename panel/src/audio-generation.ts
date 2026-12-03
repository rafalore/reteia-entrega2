import { assertAgentEnabled } from './agent-killswitch';
/**
 * @file audio-generation.ts
 * @brief AI audio generation (voice, music, SFX) and job tracking.
 *
 * @description
 * Generates audio assets for video post-production and standalone use. Supports
 * ElevenLabs text-to-speech, Stable Audio text-to-music, generic local audio
 * endpoints and a mock mode that emits silent WAV files for testing. Jobs are
 * persisted through `db.ts` so callers can poll status asynchronously.
 *
 * Responsibilities:
 *   - Build audio prompts from master prompts and post context.
 *   - Generate audio via ElevenLabs, Stable Audio, local endpoints or mock mode.
 *   - Save generated files under `public/generated/audio`.
 *   - Update audio job records with status, URLs, local paths and errors.
 *   - Provide job status lookups.
 *
 * Related files:
 *   - `config.ts`: audio generation defaults.
 *   - `db.ts`: audio configs and audio job CRUD.
 *   - `llm.ts`: system prompt construction.
 *   - `security.ts`: SSRF allow-list checks.
 */

import { mkdirSync } from 'fs';
import { resolve, join } from 'path';
import { getPromptByName, getAudioJob, updateAudioJob, type AudioConfig } from './db';
import { getBrand, renderBrandTemplate } from './brand';
import { config } from './config';
import { logger } from './logger';
import { assertUrlAllowed, pinnedFetch } from './security';

/** Default audio master prompt used when no DB prompt is stored. */
const DEFAULT_AUDIO_MASTER_PROMPT = `Generá una pieza de audio para acompañar un video de {{company_name}}.

Tipo: música de fondo / FX / voice-over según corresponda.

Características:
- Estado de ánimo: profesional, tecnológico, inspirador.
- Duración: ajustar a la duración del video.
- Evitar letras o voces salvo que sea voice-over aprobado.
- Debe integrarse sin tapar el mensaje principal.

Mensaje del post: {{post.title}}`;

/**
 * @summary Options for `generateAudio`.
 */
export interface GenerateAudioOptions {
  /** Motion/direction prompt for the audio. */
  prompt?: string;
  /** Post title used as context. */
  postTitle?: string;
  /** Post content used as context. */
  postContent?: string;
  /** Target duration in seconds. */
  duration?: number;
  /** Database job id to update. */
  jobId?: number;
  /** Filename slug. */
  slug?: string;
  /** Modo test: genera un audio dummy sin llamar a APIs externas. */
  mock?: boolean;
}

/**
 * @summary Result of an audio generation call.
 */
export interface GenerateAudioResult {
  /** Whether the audio was generated and saved. */
  success: boolean;
  /** Absolute local path. */
  path?: string;
  /** Public URL. */
  url?: string;
  /** Audio duration in seconds. */
  duration?: number;
  /** Error message on failure. */
  error?: string;
}

/**
 * @summary Status snapshot of an audio job.
 */
export interface AudioJobStatus {
  /** Whether the job finished successfully. */
  success: boolean;
  /** Job status string. */
  status: string;
  /** Public audio URL when succeeded. */
  audioUrl?: string | null;
  /** Stored error when failed. */
  error?: string | null;
}

/**
 * @summary Build the narration text for text-to-speech.
 * @description Returns the post content when available, falling back to the
 * user's direction prompt. The conversational system master is never used:
 * a TTS model reads the `text` field verbatim, so sending system or domain
 * prompts would narrate the instructions out loud.
 *
 * @param options - Generation options.
 * @returns Trimmed narration text (may be empty when no content exists).
 */
export function buildNarrationText(options: GenerateAudioOptions): string {
  return (options.postContent || options.prompt || '').trim();
}

/**
 * @summary Build a music/SFX direction prompt for generative audio models.
 * @description Renders the audio master prompt with brand and post variables
 * and appends the user's direction prompt. It does NOT wrap the result with
 * the conversational system master: media models consume the whole prompt as
 * creative direction, so guardrails text would pollute the generated audio.
 *
 * @param options - Generation options.
 * @returns Fully assembled prompt string.
 */
export function buildAudioPrompt(options: GenerateAudioOptions): string {
  const domainMaster = getPromptByName('audio_master')?.content || DEFAULT_AUDIO_MASTER_PROMPT;
  const extraContext: Record<string, string> = {};
  if (options.postTitle) extraContext['post.title'] = options.postTitle;
  if (options.postContent) extraContext['post.content'] = options.postContent;

  const brand = getBrand();
  const renderedDomain = renderBrandTemplate(domainMaster, { ...brand, ...extraContext } as any);
  const technicalPrompt = options.prompt?.trim()
    ? `Prompt de dirección del usuario: ${options.prompt.trim()}`
    : 'Generá el audio siguiendo las directrices del dominio.';
  return `--- PROMPT TÉCNICO DE AUDIO ---\n\n${renderedDomain.trim()}\n\n${technicalPrompt}`;
}

/**
 * @summary Sanitize a string for use in filenames.
 *
 * @param name - Raw name.
 * @returns Lowercase, ASCII, hyphenated slug truncated to 50 chars.
 */
function sanitizeSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
}

/**
 * @summary Return (and create if needed) the generated audio directory.
 *
 * @returns Absolute path to `public/generated/audio`.
 */
function getGeneratedAudioDir(): string {
  const dir = resolve(config.siteRoot, 'public/generated/audio');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * @summary Build a filename for an audio asset.
 *
 * @param slug - Base slug.
 * @param provider - Provider key (affects extension).
 * @returns Filename with timestamp.
 */
function audioFilename(slug: string, provider: string): string {
  const safeSlug = sanitizeSlug(slug || 'audio');
  const timestamp = Date.now();
  const ext = provider === 'elevenlabs' ? 'mp3' : 'wav';
  return `${safeSlug}-${timestamp}.${ext}`;
}

/**
 * @summary Save an audio buffer to disk.
 *
 * @param buffer - Audio bytes.
 * @param filename - Output filename.
 * @returns Absolute local path and public URL.
 */
async function saveAudioFile(buffer: Buffer, filename: string): Promise<{ localPath: string; url: string }> {
  const dir = getGeneratedAudioDir();
  const localPath = join(dir, filename);
  const { writeFileSync } = await import('fs');
  writeFileSync(localPath, buffer);
  const url = `/generated/audio/${filename}`;
  return { localPath, url };
}

/**
 * @summary Normalize an audio config from the DB.
 *
 * @param preferredConfig - Optional preferred config.
 * @returns Active `AudioConfig` or `undefined`.
 */
function normalizeConfig(preferredConfig?: AudioConfig): AudioConfig | undefined {
  if (preferredConfig) return preferredConfig;
  const { getDefaultAudioConfig } = require('./db');
  return getDefaultAudioConfig();
}

/**
 * @summary Update an audio job record, swallowing errors.
 *
 * @param jobId - Job id.
 * @param fields - Fields to update.
 */
function updateJobProgress(jobId: number | undefined, fields: Parameters<typeof updateAudioJob>[1]) {
  if (!jobId) return;
  try {
    updateAudioJob(jobId, fields);
  } catch (err: any) {
    logger.error('[audio-generation] updateAudioJob failed:', err.message);
  }
}

// ===== ElevenLabs =====

/**
 * @summary Generate voice audio using ElevenLabs.
 *
 * @param options - Generation options.
 * @param cfg - Audio config with API key and voice/model.
 * @returns Generation result.
 */
async function generateWithElevenLabs(options: GenerateAudioOptions, cfg: AudioConfig): Promise<GenerateAudioResult> {
  const apiKey = cfg.api_key || '';
  if (!apiKey) {
    return { success: false, error: 'Falta API key de ElevenLabs.' };
  }

  const voiceId = cfg.model || '21m00Tcm4TlvDq8ikWAM';
  const model = 'eleven_multilingual_v2';
  // El TTS lee el campo `text` literalmente: se narra ÚNICAMENTE el contenido
  // del post (o el prompt de dirección), jamás el system master o el dominio.
  const narration = buildNarrationText(options);
  if (!narration) {
    const error = 'No hay contenido para narrar: vinculá un draft con contenido o escribí un prompt de dirección.';
    updateJobProgress(options.jobId, { status: 'failed', error });
    return { success: false, error };
  }

  updateJobProgress(options.jobId, { status: 'processing' });

  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: narration,
        model_id: model,
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `ElevenLabs HTTP ${res.status}: ${text}` };
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    const filename = audioFilename(options.slug || options.postTitle || 'voice', 'elevenlabs');
    const { localPath, url } = await saveAudioFile(buffer, filename);
    const duration = options.duration || 0;

    updateJobProgress(options.jobId, {
      status: 'succeeded',
      audioUrl: url,
      localPath,
      duration,
    });

    return { success: true, path: localPath, url, duration };
  } catch (err: any) {
    const error = `ElevenLabs error: ${err.message}`;
    updateJobProgress(options.jobId, { status: 'failed', error });
    return { success: false, error };
  }
}

// ===== Stable Audio =====

/**
 * @summary Generate music/audio using Stable Audio.
 *
 * @param options - Generation options.
 * @param cfg - Audio config with API key and endpoint.
 * @returns Generation result.
 */
async function generateWithStableAudio(options: GenerateAudioOptions, cfg: AudioConfig): Promise<GenerateAudioResult> {
  const apiKey = cfg.api_key || '';
  if (!apiKey) {
    return { success: false, error: 'Falta API key de Stable Audio.' };
  }

  const baseEndpoint = (cfg.endpoint || 'https://api.stability.ai/v2beta/audio').replace(/\/$/, '');
  const ssrfError = await assertUrlAllowed(`${baseEndpoint}/text-to-music`);
  if (ssrfError) {
    return { success: false, error: `Stable Audio error: ${ssrfError}` };
  }

  const finalPrompt = buildAudioPrompt(options);
  const duration = options.duration || 10;

  updateJobProgress(options.jobId, { status: 'processing' });

  try {
    const formData = new FormData();
    formData.append('prompt', finalPrompt);
    formData.append('duration_seconds', String(duration));
    formData.append('steps', '50');

    const res = await pinnedFetch(`${baseEndpoint}/text-to-music`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `Stable Audio HTTP ${res.status}: ${text}` };
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    const filename = audioFilename(options.slug || options.postTitle || 'music', 'stable_audio');
    const { localPath, url } = await saveAudioFile(buffer, filename);

    updateJobProgress(options.jobId, {
      status: 'succeeded',
      audioUrl: url,
      localPath,
      duration,
    });

    return { success: true, path: localPath, url, duration };
  } catch (err: any) {
    const error = `Stable Audio error: ${err.message}`;
    updateJobProgress(options.jobId, { status: 'failed', error });
    return { success: false, error };
  }
}

// ===== Local =====

/**
 * @summary Generate audio using a local/self-hosted endpoint.
 *
 * @param options - Generation options.
 * @param cfg - Audio config with endpoint.
 * @returns Generation result.
 */
async function generateWithLocalAudio(options: GenerateAudioOptions, cfg: AudioConfig): Promise<GenerateAudioResult> {
  const endpoint = (cfg.endpoint || '').replace(/\/$/, '');
  if (!endpoint) {
    return { success: false, error: 'Falta endpoint del servicio de audio local.' };
  }

  const ssrfError = await assertUrlAllowed(endpoint);
  if (ssrfError) {
    return { success: false, error: `Local audio error: ${ssrfError}` };
  }

  const finalPrompt = buildAudioPrompt(options);
  const duration = options.duration || 10;

  updateJobProgress(options.jobId, { status: 'processing' });

  try {
    const res = await pinnedFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: finalPrompt, duration }),
    });

    if (!res.ok) {
      return { success: false, error: `Local audio HTTP ${res.status}` };
    }

    const contentType = res.headers.get('content-type') || '';
    const ext = contentType.includes('mp3') || contentType.includes('mpeg') ? 'mp3' : contentType.includes('wav') ? 'wav' : 'mp3';
    const buffer = Buffer.from(await res.arrayBuffer());
    const filename = audioFilename(options.slug || options.postTitle || 'local-audio', `local-${ext}`);
    const { localPath, url } = await saveAudioFile(buffer, filename);

    updateJobProgress(options.jobId, {
      status: 'succeeded',
      audioUrl: url,
      localPath,
      duration,
    });

    return { success: true, path: localPath, url, duration };
  } catch (err: any) {
    const error = `Local audio error: ${err.message}`;
    updateJobProgress(options.jobId, { status: 'failed', error });
    return { success: false, error };
  }
}

/**
 * @summary Generate a silent WAV buffer of a given duration.
 * @description Builds a minimal PCM WAV header and zero-filled samples. Used by
 * mock mode for tests.
 *
 * @param durationSeconds - Desired duration.
 * @param sampleRate - Samples per second (default 44100).
 * @param channels - Channel count (default 1).
 * @returns Raw WAV bytes.
 */
function generateSilentWav(durationSeconds: number, sampleRate = 44100, channels = 1): Buffer {
  const totalSamples = Math.floor(durationSeconds * sampleRate);
  const dataSize = totalSamples * channels * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      buffer.writeUInt8(str.charCodeAt(i), offset + i);
    }
  };

  writeString(0, 'RIFF');
  buffer.writeUInt32LE(36 + dataSize, 4);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * 2, 28);
  buffer.writeUInt16LE(channels * 2, 32);
  buffer.writeUInt16LE(16, 34);
  writeString(36, 'data');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < totalSamples * channels; i++) {
    buffer.writeInt16LE(0, 44 + i * 2);
  }

  return buffer;
}

/**
 * @summary Generate a silent/mock audio file without calling external APIs.
 *
 * @param options - Generation options.
 * @returns Generation result with a silent WAV.
 */
async function generateMockAudio(options: GenerateAudioOptions): Promise<GenerateAudioResult> {
  const duration = Number.isFinite(options.duration || 0) ? (options.duration || 1) : 1;
  const safeDuration = Math.max(1, Math.min(duration, 30));
  const filename = audioFilename(options.slug || 'mock-audio', 'mock');
  const buffer = generateSilentWav(safeDuration);
  const { localPath, url } = await saveAudioFile(buffer, filename.replace(/\.[^.]+$/, '.wav'));

  updateJobProgress(options.jobId, {
    status: 'succeeded',
    audioUrl: url,
    localPath,
    duration: safeDuration,
  });

  return { success: true, path: localPath, url, duration: safeDuration };
}

// ===== Public API =====

/**
 * @summary Main audio generation entry point.
 * @description Dispatches to ElevenLabs, Stable Audio, local endpoints or mock
 * mode based on the active audio config. Updates the audio job record along the
 * way and returns the result.
 *
 * @param options - Generation options.
 * @param preferredConfig - Optional specific audio config.
 * @returns Audio generation result.
 *
 * @example
 * ```ts
 * const result = await generateAudio({
 *   prompt: 'Música tecnológica inspiradora',
 *   duration: 15,
 * });
 * ```
 */
export async function generateAudio(options: GenerateAudioOptions, preferredConfig?: AudioConfig): Promise<GenerateAudioResult> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  if (options.mock) {
    return generateMockAudio(options);
  }

  const cfg = normalizeConfig(preferredConfig);
  if (!cfg) {
    const error = 'No hay configuración de audio activa.';
    updateJobProgress(options.jobId, { status: 'failed', error });
    return { success: false, error };
  }

  switch (cfg.provider) {
    case 'elevenlabs':
      return generateWithElevenLabs(options, cfg);
    case 'stable_audio':
      return generateWithStableAudio(options, cfg);
    case 'local':
      return generateWithLocalAudio(options, cfg);
    case 'suno':
    case 'udio': {
      const error = `Provider ${cfg.provider} requiere integración manual/flujo web porque no expone una API directa/simple desde el panel.`;
      updateJobProgress(options.jobId, { status: 'failed', error });
      return { success: false, error };
    }
    default: {
      const error = `Provider de audio no soportado: ${cfg.provider}`;
      updateJobProgress(options.jobId, { status: 'failed', error });
      return { success: false, error };
    }
  }
}

/**
 * @summary Look up the current status of an audio job.
 *
 * @param jobId - Audio job id.
 * @returns Job status snapshot.
 */
export async function getAudioJobStatus(jobId: number): Promise<AudioJobStatus> {
  const job = getAudioJob(jobId);
  if (!job) {
    return { success: false, status: 'unknown', error: 'Job no encontrado.' };
  }
  return {
    success: job.status === 'succeeded',
    status: job.status,
    audioUrl: job.audio_url,
    error: job.error,
  };
}
