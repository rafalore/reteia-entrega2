import { getAudioConfigById } from './db';
import { assertUrlAllowed, pinnedFetch } from './security';

export interface AudioTestResult {
  success: boolean;
  error?: string;
}

export async function testAudioConfig(configId: number): Promise<AudioTestResult> {
  const cfg = getAudioConfigById(configId);
  if (!cfg) {
    return { success: false, error: 'Configuración no encontrada' };
  }

  const provider = cfg.provider;
  const apiKey = cfg.api_key || '';
  const endpoint = (cfg.endpoint || '').replace(/\/$/, '');

  if (provider === 'elevenlabs') {
    if (!apiKey) {
      return { success: false, error: 'Falta API key de ElevenLabs.' };
    }
    try {
      const res = await fetch('https://api.elevenlabs.io/v1/voices', {
        headers: { 'xi-api-key': apiKey },
      });
      if (!res.ok) {
        const text = await res.text();
        return { success: false, error: `ElevenLabs HTTP ${res.status}: ${text}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: `ElevenLabs error: ${err.message}` };
    }
  }

  if (provider === 'suno') {
    return { success: false, error: 'Provider Suno no soporta test automático.' };
  }

  if (provider === 'udio') {
    return { success: false, error: 'Provider Udio no soporta test automático.' };
  }

  if (provider === 'stable_audio') {
    if (!apiKey) {
      return { success: false, error: 'Falta API key de Stable Audio.' };
    }
    try {
      const url = endpoint || 'https://api.stability.ai/v2beta/audio';
      const ssrfError = await assertUrlAllowed(url);
      if (ssrfError) {
        return { success: false, error: `Stable Audio error: ${ssrfError}` };
      }
      const res = await pinnedFetch(`${url}/credits`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) {
        const text = await res.text();
        return { success: false, error: `Stable Audio HTTP ${res.status}: ${text}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: `Stable Audio error: ${err.message}` };
    }
  }

  if (provider === 'local') {
    if (!endpoint) {
      return { success: false, error: 'Falta endpoint del servicio de audio local.' };
    }
    const ssrfError = await assertUrlAllowed(endpoint);
    if (ssrfError) {
      return { success: false, error: `Local audio error: ${ssrfError}` };
    }
    try {
      const res = await pinnedFetch(endpoint);
      if (!res.ok) {
        return { success: false, error: `Local audio HTTP ${res.status}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: `Local audio error: ${err.message}` };
    }
  }

  return { success: false, error: `Provider ${provider} no soporta test automático.` };
}
