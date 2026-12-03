/**
 * brand-voice-slop-terms.test.ts - Términos slop por tenant en la voz de
 * marca (CW-188).
 *
 * Cubre el cable completo del campo `slop_terms` del perfil de voz de marca:
 *  - Persistencia en brand_voice_profiles (create/update, con y sin scope de
 *    tenant) y migración liviana de arranque para DBs existentes.
 *  - brandVoiceFromProfile: parsea slop_terms serializado y lo expone al
 *    linter de captions (junto a tone_words/forbidden_words).
 *  - lintCaption: detecta los términos slop propios del tenant además de la
 *    lista base.
 *  - buildBrandVoicePrompt: inyecta los términos slop en el prompt de voz de
 *    marca que consumen los playbooks.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';

if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
}
if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
}

import {
  db,
  createBrandVoiceProfile,
  getBrandVoiceProfile,
  updateBrandVoiceProfile,
  deleteBrandVoiceProfile,
} from './db';
import { lintCaption, brandVoiceFromProfile } from './caption-lint';
import { buildBrandVoicePrompt } from './brand-voice';

describe('slop_terms por tenant en brand_voice_profiles (CW-188)', () => {
  beforeEach(() => {
    db.exec('DELETE FROM brand_voice_profiles');
  });

  it('createBrandVoiceProfile persiste slop_terms como JSON', () => {
    const profile = createBrandVoiceProfile({
      name: 'Corporativo',
      slop_terms: ['promo del mes', 'no te lo pierdas'],
    });
    expect(profile.slop_terms).toBe(JSON.stringify(['promo del mes', 'no te lo pierdas']));

    const retrieved = getBrandVoiceProfile(profile.id);
    expect(JSON.parse(retrieved!.slop_terms)).toEqual(['promo del mes', 'no te lo pierdas']);
  });

  it('el default de slop_terms es un array vacío', () => {
    const profile = createBrandVoiceProfile({ name: 'Sin slop' });
    expect(JSON.parse(profile.slop_terms)).toEqual([]);
  });

  it('updateBrandVoiceProfile actualiza slop_terms sin pisar el resto', () => {
    const profile = createBrandVoiceProfile({
      name: 'Corporativo',
      tone_words: ['directo'],
      slop_terms: ['promo del mes'],
    });
    const updated = updateBrandVoiceProfile(profile.id, { slop_terms: ['oferton'] });
    expect(JSON.parse(updated!.slop_terms)).toEqual(['oferton']);
    expect(JSON.parse(updated!.tone_words)).toEqual(['directo']);
  });

  it('updateBrandVoiceProfile con scope de tenant ajeno no toca la fila (fail-closed)', () => {
    const profile = createBrandVoiceProfile({
      name: 'Perfil A',
      slop_terms: ['promo del mes'],
      tenant_id: 'tenant-a',
    });
    const result = updateBrandVoiceProfile(profile.id, { slop_terms: ['hackeado'] }, 'tenant-b');
    expect(result).toBeUndefined();
    expect(JSON.parse(getBrandVoiceProfile(profile.id)!.slop_terms)).toEqual(['promo del mes']);
  });

  it('updateBrandVoiceProfile con scope correcto sí actualiza', () => {
    const profile = createBrandVoiceProfile({
      name: 'Perfil A',
      slop_terms: ['promo del mes'],
      tenant_id: 'tenant-a',
    });
    const updated = updateBrandVoiceProfile(profile.id, { slop_terms: ['oferton'] }, 'tenant-a');
    expect(updated).toBeDefined();
    expect(JSON.parse(updated!.slop_terms)).toEqual(['oferton']);
  });

  it('brandVoiceFromProfile expone slop_terms del perfil al linter', () => {
    const profile = createBrandVoiceProfile({
      name: 'Corporativo',
      slop_terms: ['promo del mes'],
    });
    const brandVoice = brandVoiceFromProfile(profile);
    expect(brandVoice).toBeDefined();
    expect(brandVoice!.slopTerms).toEqual(['promo del mes']);
    expect(brandVoice!.forbiddenWords).toEqual([]);
    expect(brandVoice!.toneWords).toEqual([]);
  });

  it('brandVoiceFromProfile devuelve undefined cuando el perfil no aporta datos', () => {
    expect(brandVoiceFromProfile(null)).toBeUndefined();
    expect(brandVoiceFromProfile({})).toBeUndefined();
    const empty = createBrandVoiceProfile({ name: 'Vacío' });
    expect(brandVoiceFromProfile(empty)).toBeUndefined();
  });

  it('el linter detecta los términos slop del tenant vía brandVoiceFromProfile', () => {
    const profile = createBrandVoiceProfile({
      name: 'Corporativo',
      slop_terms: ['promo del mes'],
    });
    const result = lintCaption('¿Viste la promo del mes? Aprovechala. #oferta', {
      brandVoice: brandVoiceFromProfile(profile),
    });
    const issue = result.issues.find(i => i.id === 'slop');
    expect(issue).toBeDefined();
    expect(issue!.message).toContain('promo del mes');
    expect(result.ok).toBe(true); // el linter nunca bloquea
  });

  it('el perfil sin slop_terms sigue aceptando tone_words/forbidden_words como antes', () => {
    const profile = createBrandVoiceProfile({
      name: 'Clásico',
      tone_words: ['directo'],
      forbidden_words: ['jerga'],
    });
    const brandVoice = brandVoiceFromProfile(profile);
    expect(brandVoice).toBeDefined();
    expect(brandVoice!.toneWords).toEqual(['directo']);
    expect(brandVoice!.forbiddenWords).toEqual(['jerga']);
    // Contrato: sin términos slop la clave ni siquiera aparece (shape previo a CW-188).
    expect(brandVoice!.slopTerms).toBeUndefined();
  });

  it('buildBrandVoicePrompt inyecta los términos slop en el prompt de voz', () => {
    const profile = createBrandVoiceProfile({
      name: 'Corporativo',
      slop_terms: ['promo del mes', 'no te lo pierdas'],
    });
    const prompt = buildBrandVoicePrompt(profile);
    expect(prompt).toContain('Frases de IA genérica a evitar (slop)');
    expect(prompt).toContain('promo del mes');
    expect(prompt).toContain('no te lo pierdas');
  });

  it('buildBrandVoicePrompt omite la línea slop cuando no hay términos', () => {
    // Ojo: el nombre del perfil se imprime en el prompt ("Perfil: X"), así que
    // no puede contener la palabra "slop" o el toContain fallaría por el nombre.
    const profile = createBrandVoiceProfile({ name: 'Corporativo' });
    const prompt = buildBrandVoicePrompt(profile);
    expect(prompt).not.toContain('slop');
  });
});
