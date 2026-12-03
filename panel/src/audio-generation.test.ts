/**
 * audio-generation.test.ts - Unit tests for audio prompt building and TTS hardening.
 *
 * Covers buildNarrationText() and buildAudioPrompt() plus the ElevenLabs path
 * of generateAudio(): the TTS `text` field must contain only the post content
 * (or the user direction prompt), never the conversational system master —
 * a TTS model reads the text verbatim and would narrate the guardrails out
 * loud (CW-95 H1).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, afterEach } from 'bun:test';
import { buildNarrationText, buildAudioPrompt, generateAudio, type GenerateAudioOptions } from './audio-generation';
import type { AudioConfig } from './db';

describe('audio-generation', () => {
  describe('buildNarrationText', () => {
    /**
     * prioriza el contenido del post sobre el prompt de dirección - The post
     * content is the narration source of truth when both are present.
     */
    it('prioriza el contenido del post sobre el prompt de dirección', () => {
      const options: GenerateAudioOptions = {
        prompt: 'Música tecnológica',
        postTitle: 'WiFi 7',
        postContent: 'El nuevo estándar WiFi 7 llega a las pymes.',
      };
      expect(buildNarrationText(options)).toBe('El nuevo estándar WiFi 7 llega a las pymes.');
    });

    /**
     * usa el prompt de dirección como fallback - Without post content the
     * user direction prompt becomes the narration text.
     */
    it('usa el prompt de dirección como fallback', () => {
      expect(buildNarrationText({ prompt: 'Mensaje de bienvenida' })).toBe('Mensaje de bienvenida');
    });

    /**
     * recorta espacios y devuelve vacío sin contenido - Empty or whitespace
     * inputs produce an empty string so callers can fail with a clear error.
     */
    it('recorta espacios y devuelve vacío sin contenido', () => {
      expect(buildNarrationText({ prompt: '  narrá esto  ' })).toBe('narrá esto');
      expect(buildNarrationText({})).toBe('');
      expect(buildNarrationText({ postContent: '   ' })).toBe('');
    });
  });

  describe('buildAudioPrompt', () => {
    /**
     * incluye el master de audio y la dirección del usuario - Music/SFX
     * prompts keep the domain master and the user direction block.
     */
    it('incluye el master de audio y la dirección del usuario', () => {
      const prompt = buildAudioPrompt({ prompt: 'Música épica', postTitle: 'Lanzamiento' });
      expect(prompt).toContain('PROMPT TÉCNICO DE AUDIO');
      expect(prompt).toContain('Prompt de dirección del usuario: Música épica');
      expect(prompt.length).toBeGreaterThan(0);
    });

    /**
     * nunca incluye el system master conversacional - Media models consume
     * the whole prompt as creative direction; guardrails text would pollute
     * the generated audio (CW-95 H1).
     */
    it('nunca incluye el system master conversacional', () => {
      const prompt = buildAudioPrompt({ prompt: 'Música épica' });
      expect(prompt).not.toContain('Sos el motor de inteligencia artificial');
      expect(prompt).not.toContain('Guardrails de seguridad');
    });
  });

  describe('generateAudio (ElevenLabs)', () => {
    const elevenLabsConfig: AudioConfig = {
      id: 1,
      provider: 'elevenlabs',
      name: 'test-elevenlabs',
      api_key: 'test-api-key',
      endpoint: null,
      model: null,
      sort_order: 0,
      is_default: 1,
      is_active: 1,
      created_at: '',
      updated_at: '',
    };

    let fetchCalls = 0;
    let seenBody = '';
    const originalFetch = globalThis.fetch;

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    /**
     * envía solo el contenido como texto narrado - The TTS request text must
     * be the post content, never the system prompt (CW-95 H1).
     */
    it('envía solo el contenido como texto narrado', async () => {
      fetchCalls = 0;
      globalThis.fetch = (async (_url: any, init: any) => {
        fetchCalls++;
        seenBody = init.body;
        // Fallar después de capturar el body evita escribir archivos en disco.
        throw new Error('network aborted by test');
      }) as any;

      const result = await generateAudio({
        prompt: 'Mensaje de bienvenida',
        postContent: 'Bienvenidos a nuestro webinar de conectividad.',
      }, elevenLabsConfig);

      expect(fetchCalls).toBe(1);
      const body = JSON.parse(seenBody);
      expect(body.text).toBe('Bienvenidos a nuestro webinar de conectividad.');
      expect(body.text).not.toContain('Sos el motor de inteligencia artificial');
      expect(body.text).not.toContain('PROMPT TÉCNICO DE AUDIO');
      expect(result.success).toBe(false);
    });

    /**
     * falla con error claro cuando no hay contenido para narrar - An empty
     * narration must not reach the provider and must report a clear error.
     */
    it('falla con error claro cuando no hay contenido para narrar', async () => {
      fetchCalls = 0;
      seenBody = '';
      globalThis.fetch = (async () => {
        fetchCalls++;
        throw new Error('should not be called');
      }) as any;

      const result = await generateAudio({ prompt: '   ' }, elevenLabsConfig);

      expect(fetchCalls).toBe(0);
      expect(result.success).toBe(false);
      expect(result.error).toContain('contenido');
    });
  });
});
