/**
 * Activa el módulo de video resumible en Instagram (REELS) para todos los tenants.
 * Uso: bun scripts/enable-instagram-video.ts
 */
import { setFeatureOverride, getFeatureOverride } from '../src/db';

const FEATURE = 'instagram_resumable_video';

setFeatureOverride(FEATURE, true);

const enabled = getFeatureOverride(FEATURE);
console.log(`[enable-instagram-video] feature=${FEATURE} enabled=${enabled}`);
if (enabled !== true) {
  console.error('[enable-instagram-video] ERROR: el override no quedó activo');
  process.exit(1);
}
console.log('[enable-instagram-video] OK');
