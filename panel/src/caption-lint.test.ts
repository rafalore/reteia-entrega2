/**
 * caption-lint.test.ts - Tests del linter de captions de Instagram.
 *
 * Cubre:
 *  - Gancho en los primeros 125 caracteres (warning si no hay senial).
 *  - Maximo de hashtags (error si se supera el limite de Meta, 5 por default).
 *  - Longitud total del caption (error si supera 2200).
 *  - Checklist de voz de marca: expresiones a evitar y palabras de tono.
 *  - brandVoiceFromProfile: parseo de tone_words/forbidden_words serializados.
 *  - Comportamiento no bloqueante: solo avisos, ok = sin errores.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { lintCaption, brandVoiceFromProfile, CAPTION_SLOP_TERMS } from './caption-lint';

describe('lintCaption - slop (frases hechas de IA)', () => {
  it('advierte cuando aparecen frases slop', () => {
    const result = lintCaption('¿Querés vender más? En la era digital es imprescindible potenciar tu marca. Seguí para más. #marketing');
    const issue = result.issues.find(i => i.id === 'slop');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('warning');
    expect(issue!.message).toContain('era digital');
    expect(result.ok).toBe(true); // nunca bloquea
  });

  it('matchea sin tildes y case-insensitive', () => {
    const result = lintCaption('GUIA DEFINITIVA para llevar tu negocio AL SIGUIENTE NIVEL');
    const issue = result.issues.find(i => i.id === 'slop');
    expect(issue).toBeDefined();
    expect(issue!.message).toContain('guia definitiva');
  });

  it('respeta word boundary (no matchea subcadenas)', () => {
    const result = lintCaption('Hackeamos el proceso de cocción lento con paciencia.');
    expect(result.issues.find(i => i.id === 'slop')).toBeUndefined();
  });

  it('se puede apagar con slop: false', () => {
    const result = lintCaption('En el mundo actual todo cambia. #tips', { slop: false });
    expect(result.issues.find(i => i.id === 'slop')).toBeUndefined();
  });

  it('suma términos slop extra del tenant', () => {
    const result = lintCaption('¿Viste la promo del mes? #oferta', {
      brandVoice: { slopTerms: ['promo del mes'] },
    });
    const issue = result.issues.find(i => i.id === 'slop');
    expect(issue).toBeDefined();
    expect(issue!.message).toContain('promo del mes');
  });

  it('los captions correctos existentes no tienen issue slop', () => {
    expect(lintCaption('¿Querés crecer en redes? Te damos 3 consejos probados 🚀 #marketing #redes #pymes').issues.find(i => i.id === 'slop')).toBeUndefined();
    expect(lintCaption('¿Sabías que podés automatizar tus publicaciones? Te mostramos cómo. #marketing #redes').issues.find(i => i.id === 'slop')).toBeUndefined();
  });

  it('CAPTION_SLOP_TERMS es una lista no vacía de frases en español', () => {
    expect(CAPTION_SLOP_TERMS.length).toBeGreaterThanOrEqual(30);
    for (const term of CAPTION_SLOP_TERMS) {
      expect(term).toBe(term.toLowerCase());
      expect(term.length).toBeGreaterThan(2);
    }
  });
});

describe('lintCaption - gancho inicial', () => {
  it('no advierte cuando el gancho esta en los primeros 125 caracteres', () => {
    const result = lintCaption('¿Sabías que podés automatizar tus publicaciones? Te mostramos cómo. #marketing #redes');
    expect(result.issues.find(i => i.id === 'hook')).toBeUndefined();
  });

  it('advierte cuando los primeros 125 caracteres no enganchan', () => {
    const filler = 'Este es un texto descriptivo bastante plano que resume el contenido del post sin llamados directos ni preguntas ni numeros hasta superar el limite inicial de caracteres establecido por el linter de captions ';
    const result = lintCaption(filler + '¿pregunta al final?');
    const hook = result.issues.find(i => i.id === 'hook');
    expect(hook).toBeDefined();
    expect(hook!.severity).toBe('warning');
    expect(hook!.message).toContain('125');
  });

  it('detecta gancho por numero, emoji o tratamiento directo', () => {
    expect(lintCaption('5 tips para mejorar tu feed #tips').issues.find(i => i.id === 'hook')).toBeUndefined();
    expect(lintCaption('🚀 Lanzamos la nueva funcionalidad #novedad').issues.find(i => i.id === 'hook')).toBeUndefined();
    expect(lintCaption('Vos podés programar todo desde un solo lugar #tips').issues.find(i => i.id === 'hook')).toBeUndefined();
  });

  it('respeta hookChars configurable', () => {
    const caption = 'x'.repeat(50) + '¿Viste lo que se puede hacer?';
    expect(lintCaption(caption, { hookChars: 40 }).issues.find(i => i.id === 'hook')).toBeDefined();
    expect(lintCaption(caption, { hookChars: 500 }).issues.find(i => i.id === 'hook')).toBeUndefined();
  });
});

describe('lintCaption - hashtags', () => {
  it('acepta hasta 5 hashtags (limite Meta desde dic-2025)', () => {
    const caption = '¿Viste lo nuevo? #uno #dos #tres #cuatro #cinco';
    const result = lintCaption(caption);
    expect(result.issues.find(i => i.id === 'hashtags')).toBeUndefined();
    expect(result.ok).toBe(true);
  });

  it('error al superar el maximo de hashtags', () => {
    const caption = '¿Viste lo nuevo? #uno #dos #tres #cuatro #cinco #seis';
    const result = lintCaption(caption);
    const issue = result.issues.find(i => i.id === 'hashtags');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('error');
    expect(issue!.message).toContain('6');
    expect(issue!.message).toContain('5');
    expect(result.ok).toBe(false);
  });

  it('respeta maxHashtags configurable', () => {
    const caption = '¿Viste? #uno #dos #tres';
    expect(lintCaption(caption, { maxHashtags: 3 }).issues.find(i => i.id === 'hashtags')).toBeUndefined();
    expect(lintCaption(caption, { maxHashtags: 2 }).issues.find(i => i.id === 'hashtags')).toBeDefined();
  });

  it('cuenta hashtags con caracteres unicode', () => {
    const caption = '¿Viste? #café #naïve #día #año #münchen #extra';
    const result = lintCaption(caption);
    expect(result.issues.find(i => i.id === 'hashtags')!.message).toContain('6');
  });
});

describe('lintCaption - longitud', () => {
  it('error cuando supera los 2200 caracteres', () => {
    const caption = '¿Empezamos? ' + 'x'.repeat(2200);
    const result = lintCaption(caption);
    const issue = result.issues.find(i => i.id === 'length');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('error');
    expect(result.ok).toBe(false);
  });

  it('acepta captions dentro del limite', () => {
    const caption = '¿Empezamos? ' + 'x'.repeat(2000);
    const result = lintCaption(caption);
    expect(result.issues.find(i => i.id === 'length')).toBeUndefined();
  });

  it('respeta maxLength configurable', () => {
    const caption = '¿Viste? ' + 'x'.repeat(100);
    expect(lintCaption(caption, { maxLength: 50 }).issues.find(i => i.id === 'length')).toBeDefined();
    expect(lintCaption(caption, { maxLength: 500 }).issues.find(i => i.id === 'length')).toBeUndefined();
  });
});

describe('lintCaption - voz de marca', () => {
  it('advierte cuando aparece una expresion a evitar', () => {
    const result = lintCaption('¿Viste esta ganga imperdible? #oferta', {
      brandVoice: { forbiddenWords: ['ganga', 'imperdible'] },
    });
    const issues = result.issues.filter(i => i.id === 'brand-forbidden');
    expect(issues.length).toBe(2);
    expect(issues.every(i => i.severity === 'warning')).toBe(true);
    expect(result.ok).toBe(true); // nunca bloquea
  });

  it('match case-insensitive con word boundary', () => {
    const result = lintCaption('¿Viste esta GANGA? #oferta', {
      brandVoice: { forbiddenWords: ['ganga'] },
    });
    expect(result.issues.find(i => i.id === 'brand-forbidden')?.message).toContain('ganga');
  });

  it('advierte cuando no se detecta el tono de marca', () => {
    const result = lintCaption('Publicamos contenido nuevo hoy.', {
      brandVoice: { toneWords: ['cercano', 'profesional'] },
    });
    const issue = result.issues.find(i => i.id === 'brand-tone');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('warning');
  });

  it('no advierte de tono cuando alguna palabra de tono esta presente', () => {
    const result = lintCaption('Un trato cercano con cada cliente.', {
      brandVoice: { toneWords: ['cercano', 'profesional'] },
    });
    expect(result.issues.find(i => i.id === 'brand-tone')).toBeUndefined();
  });

  it('sin perfil de voz de marca no agrega issues de marca', () => {
    const result = lintCaption('¿Viste esta ganga? #oferta');
    expect(result.issues.filter(i => i.id.startsWith('brand-'))).toHaveLength(0);
  });
});

describe('lintCaption - casos generales', () => {
  it('caption vacio: warning y ok true', () => {
    const result = lintCaption('   ');
    expect(result.issues.find(i => i.id === 'empty')).toBeDefined();
    expect(result.ok).toBe(true);
  });

  it('caption null/undefined no lanza excepcion', () => {
    const result = lintCaption(null as any);
    expect(result.issues.find(i => i.id === 'empty')).toBeDefined();
  });

  it('caption correcto no tiene issues y ok true', () => {
    const result = lintCaption('¿Querés crecer en redes? Te damos 3 consejos probados 🚀 #marketing #redes #pymes');
    expect(result.issues).toHaveLength(0);
    expect(result.ok).toBe(true);
  });

  it('ordena errores antes que warnings', () => {
    const caption = 'texto plano sin gancho ' + '#a #b #c #d #e #f';
    const result = lintCaption(caption);
    expect(result.issues.length).toBeGreaterThan(1);
    expect(result.issues[0].severity).toBe('error');
  });

  it('tolera input no string', () => {
    const result = lintCaption(123 as any);
    expect(result.ok).toBe(true);
  });
});

describe('brandVoiceFromProfile', () => {
  it('parsea tone_words y forbidden_words serializados como JSON', () => {
    const bv = brandVoiceFromProfile({
      tone_words: '["cercano","claro"]',
      forbidden_words: '["ganga"]',
    });
    expect(bv).toEqual({ forbiddenWords: ['ganga'], toneWords: ['cercano', 'claro'] });
  });

  it('devuelve undefined sin perfil o sin datos', () => {
    expect(brandVoiceFromProfile(null)).toBeUndefined();
    expect(brandVoiceFromProfile(undefined)).toBeUndefined();
    expect(brandVoiceFromProfile({ tone_words: '[]', forbidden_words: null })).toBeUndefined();
  });

  it('tolera JSON invalido devolviendo listas vacias', () => {
    const bv = brandVoiceFromProfile({ tone_words: 'no-json', forbidden_words: '' });
    expect(bv).toBeUndefined();
  });

  it('integra con lintCaption via el adaptador', () => {
    const profile = { tone_words: '["profesional"]', forbidden_words: '["ganga"]' };
    const result = lintCaption('Oferta ganga de la semana.', { brandVoice: brandVoiceFromProfile(profile) });
    expect(result.issues.find(i => i.id === 'brand-forbidden')).toBeDefined();
    expect(result.issues.find(i => i.id === 'brand-tone')).toBeDefined();
  });
});
