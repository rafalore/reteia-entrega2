/**
 * caption-lint.ts - Linter de captions de Instagram con checklist de voz de marca.
 *
 * Funcion pura `lintCaption(caption, opts)` que valida:
 *  - Gancho en los primeros N caracteres (por defecto 125, lo que Instagram
 *    muestra antes del "mas").
 *  - Maximo de hashtags (por defecto 5; limite efectivo de Meta desde dic-2025).
 *  - Longitud total del caption (por defecto 2200, limite de Instagram).
 *  - Checklist de voz de marca configurable por tenant (expresiones a evitar,
 *    palabras de tono esperadas y términos slop extra), alimentada desde el
 *    perfil de voz de marca activo (brand_voice_profiles).
 *
 * El linter NUNCA bloquea: solo reporta advertencias/errores y el llamador
 * decide como mostrarlos. Pensado para integrarse en el composer/review de
 * Instagram con avisos inline.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

export type CaptionLintSeverity = 'error' | 'warning';

export interface CaptionLintIssue {
  id: string;
  severity: CaptionLintSeverity;
  message: string;
}

export interface CaptionLintBrandVoice {
  /** Expresiones prohibidas por la voz de marca (match case-insensitive). */
  forbiddenWords?: string[];
  /** Palabras representativas del tono; si ninguna aparece se avisa. */
  toneWords?: string[];
  /** Términos slop extra del tenant (se suman a CAPTION_SLOP_TERMS). */
  slopTerms?: string[];
}

export interface CaptionLintOptions {
  /** Cantidad de caracteres iniciales donde debe aparecer el gancho. */
  hookChars?: number;
  /** Maximo de hashtags permitidos. */
  maxHashtags?: number;
  /** Longitud maxima total del caption. */
  maxLength?: number;
  /** Checklist de voz de marca (por tenant). */
  brandVoice?: CaptionLintBrandVoice;
  /** Detección de slop (frases hechas de IA). Default true. */
  slop?: boolean;
}

export interface CaptionLintResult {
  /** true cuando no hay issues de severidad 'error' (puede haber warnings). */
  ok: boolean;
  issues: CaptionLintIssue[];
}

export const CAPTION_HOOK_CHARS = 125;
export const CAPTION_MAX_HASHTAGS = 5;
export const CAPTION_MAX_LENGTH = 2200;

/**
 * CAPTION_SLOP_TERMS - Léxico "slop" (contenido genérico de IA) adaptado al
 * español rioplatense: frases hechas, engagement bait y muletillas que hacen
 * que un caption suene escrito por una máquina. El match es case-insensitive
 * e ignora tildes. Un solo issue 'slop' lista todos los términos encontrados.
 */
export const CAPTION_SLOP_TERMS: string[] = [
  'en el mundo actual',
  'en la era digital',
  'en los tiempos que corren',
  'en la actualidad',
  'imprescindible',
  'potencia tu',
  'eleva tu',
  'revoluciona tu',
  'al siguiente nivel',
  'guia definitiva',
  'manual definitivo',
  'secreto mejor guardado',
  'segui para mas',
  'seguinos para mas',
  'etiqueta a alguien que',
  'doble toque si',
  'doble tap',
  'deja de scrollear',
  'no vas a poder creer',
  'no lo vas a poder creer',
  'al algoritmo le encanta',
  'el algoritmo premia',
  'guarda esto para',
  'guarda este post',
  'sumergite en',
  'descubre el poder de',
  'desbloquea el secreto',
  'la clave del exito',
  'transforma tu vida',
  'transforma tu negocio',
  'olvida todo lo que',
  'todo lo que necesitas saber',
  'la verdad que nadie te cuenta',
  'oportunidad unica',
  'ultima oportunidad',
  'antes de que sea demasiado tarde',
  'comenta si',
  'comparti si',
  'dale like si',
  'hack',
  'hacks',
  'no es solo',
];

const HASHTAG_RE = /#[\p{L}\p{N}_]+/gu;

/**
 * normalizeForSlop - Minúsculas y sin tildes, para matchear términos slop
 * contra texto con o sin acentos.
 */
function normalizeForSlop(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Seniales de gancho: pregunta/exclamacion, numero, emoji o tratamiento directo. */
const HOOK_PUNCT_RE = /[¿?¡!]/;
const HOOK_DIGIT_RE = /\d/;
const HOOK_EMOJI_RE = /\p{Extended_Pictographic}/u;
const HOOK_DIRECT_RE = /\b(vos|tu|tus|te|usted)\b/i;

/**
 * hasHookSignal - true cuando el texto arranca con algun gancho claro.
 * Checks simples y separados para facilitar el diagnostico de cada senial.
 */
function hasHookSignal(text: string): boolean {
  return HOOK_PUNCT_RE.test(text)
    || HOOK_DIGIT_RE.test(text)
    || HOOK_EMOJI_RE.test(text)
    || HOOK_DIRECT_RE.test(text);
}

/**
 * escapeRegExp - Escapa caracteres especiales para armar un regex literal.
 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * lintCaption - Valida un caption de Instagram y devuelve issues ordenados
 * por severidad (errores primero). Nunca lanza excepciones con input raro.
 */
export function lintCaption(caption: string, opts: CaptionLintOptions = {}): CaptionLintResult {
  const issues: CaptionLintIssue[] = [];
  const text = String(caption ?? '');
  const hookChars = Math.max(1, opts.hookChars ?? CAPTION_HOOK_CHARS);
  const maxHashtags = Math.max(1, opts.maxHashtags ?? CAPTION_MAX_HASHTAGS);
  const maxLength = Math.max(1, opts.maxLength ?? CAPTION_MAX_LENGTH);
  const brandVoice = opts.brandVoice || {};

  if (!text.trim()) {
    issues.push({
      id: 'empty',
      severity: 'warning',
      message: 'El caption está vacío. Escribí algo antes de publicar.',
    });
    return { ok: true, issues };
  }

  // Gancho inicial.
  const head = text.slice(0, hookChars);
  if (!hasHookSignal(head)) {
    issues.push({
      id: 'hook',
      severity: 'warning',
      message: `El comienzo no engancha: agregá una pregunta, un dato o un llamado directo en los primeros ${hookChars} caracteres (lo que se ve antes del "ver más").`,
    });
  }

  // Hashtags.
  const hashtags = text.match(HASHTAG_RE) || [];
  if (hashtags.length > maxHashtags) {
    issues.push({
      id: 'hashtags',
      severity: 'error',
      message: `Tenés ${hashtags.length} hashtags y Meta permite hasta ${maxHashtags} por caption (límite vigente desde dic-2025). Quitá ${hashtags.length - maxHashtags}.`,
    });
  }

  // Longitud total.
  if (text.length > maxLength) {
    issues.push({
      id: 'length',
      severity: 'error',
      message: `El caption tiene ${text.length} caracteres y el máximo de Instagram es ${maxLength}. Acortalo.`,
    });
  }

  // Voz de marca: expresiones a evitar.
  const forbidden = (brandVoice.forbiddenWords || []).map(w => String(w).trim()).filter(Boolean);
  for (const word of forbidden) {
    const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'iu');
    if (re.test(text)) {
      issues.push({
        id: 'brand-forbidden',
        severity: 'warning',
        message: `La expresión "${word}" figura en la lista de expresiones a evitar de la voz de marca. Revisala.`,
      });
    }
  }

  // Voz de marca: presencia del tono esperado.
  const toneWords = (brandVoice.toneWords || []).map(w => String(w).trim()).filter(Boolean);
  if (toneWords.length) {
    const present = toneWords.some(w => new RegExp(`\\b${escapeRegExp(w)}\\b`, 'iu').test(text));
    if (!present) {
      issues.push({
        id: 'brand-tone',
        severity: 'warning',
        message: `No se detectó el tono de marca (palabras como ${toneWords.slice(0, 3).map(w => `"${w}"`).join(', ')}). Considerá ajustar el texto.`,
      });
    }
  }

  // Slop: frases hechas de IA (lista base + extras del tenant).
  if (opts.slop !== false) {
    const extra = (brandVoice.slopTerms || []).map(w => String(w).trim()).filter(Boolean);
    const hay = normalizeForSlop(text);
    const found = [...CAPTION_SLOP_TERMS, ...extra].filter((term) =>
      new RegExp(`\\b${escapeRegExp(normalizeForSlop(term))}\\b`).test(hay)
    );
    if (found.length) {
      issues.push({
        id: 'slop',
        severity: 'warning',
        message: `El caption suena a texto genérico de IA (frases como ${found.slice(0, 4).map(w => `"${w}"`).join(', ')}${found.length > 4 ? ', ...' : ''}). Reescribilo con palabras concretas.`,
      });
    }
  }

  issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  return { ok: !issues.some(i => i.severity === 'error'), issues };
}

/**
 * brandVoiceFromProfile - Adapta un BrandVoiceProfile (o cualquier objeto con
 * tone_words/forbidden_words/slop_terms serializados como JSON) al shape del
 * linter. Devuelve undefined cuando no hay perfil o no aporta datos.
 * Contrato: forbiddenWords/toneWords siempre vienen (aunque sea array vacío,
 * para no romper callers existentes); slopTerms solo aparece cuando el perfil
 * aporta al menos un término, así el objeto resultante es idéntico al shape
 * previo a CW-188 cuando no hay términos slop configurados.
 */
export function brandVoiceFromProfile(profile: {
  tone_words?: string | null;
  forbidden_words?: string | null;
  slop_terms?: string | null;
} | null | undefined): CaptionLintBrandVoice | undefined {
  if (!profile) return undefined;
  const parse = (value: string | null | undefined): string[] => {
    if (!value) return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  };
  const forbiddenWords = parse(profile.forbidden_words);
  const toneWords = parse(profile.tone_words);
  const slopTerms = parse(profile.slop_terms);
  if (!forbiddenWords.length && !toneWords.length && !slopTerms.length) return undefined;
  const brandVoice: CaptionLintBrandVoice = { forbiddenWords, toneWords };
  if (slopTerms.length) brandVoice.slopTerms = slopTerms;
  return brandVoice;
}
