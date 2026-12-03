/**
 * validate.ts - Test-generate and score candidate prompts against the KB.
 *
 * testPrompt() asks the active LLM for two sample pieces of content using
 * the candidate prompt, then scores them against the brand knowledge base
 * (forbidden phrases, claims, tone, format). The pure scoring function
 * scoreAgainstKb() is exported separately so it can be unit-tested without
 * calling any LLM.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getBrandKnowledgeBase, type BrandKnowledgeBase } from '../db';
import { generateContent } from '../llm';
import { isValidScope } from './prompt-factory';

/** Max characters of a sample stored or scored. */
const SAMPLE_MAX = 2000;

/** Checklist item produced by scoreAgainstKb. */
export interface ScoreCheck {
  label: string;
  pass: boolean;
  detail: string;
}

/** Result of the pure scoring pass. */
export interface ScoreResult {
  score: number;
  checklist: ScoreCheck[];
}

/** Parse a JSON-array column tolerantly (same rules as prompt-factory). */
function parseStringArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean);
  } catch {
    // Plain text fallback: one entry per line.
  }
  return raw
    .split('\n')
    .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
    .filter(Boolean);
}

/** Extract a searchable keyword from a claim (first meaningful words). */
function claimKeyword(claim: string): string {
  return claim.split(/\s+/).slice(0, 3).join(' ').toLowerCase();
}

/**
 * scoreAgainstKb - Score sample content against the KB. Pure, no LLM.
 * @description Weights: forbidden phrases 40 (any hit zeroes the score),
 * claims 20, tone/substance 20, format 20.
 * @param samples - Generated content pieces to score.
 * @param kb - The brand knowledge base row.
 * @returns Score 0-100 plus a human-readable checklist.
 */
export function scoreAgainstKb(samples: string[], kb: BrandKnowledgeBase): ScoreResult {
  const checklist: ScoreCheck[] = [];
  const texts = samples.map((s) => (s || '').toLowerCase()).filter((s) => s.trim().length > 0);

  // 1. Forbidden phrases — any hit means automatic 0.
  const forbidden = parseStringArray(kb.forbidden_phrases).filter((p) => p !== '[COMPLETAR]');
  const hits: string[] = [];
  for (const phrase of forbidden) {
    const needle = phrase.toLowerCase();
    if (needle && texts.some((t) => t.includes(needle))) hits.push(phrase);
  }
  const forbiddenPass = hits.length === 0;
  checklist.push({
    label: 'Frases prohibidas',
    pass: forbiddenPass,
    detail: forbiddenPass
      ? forbidden.length > 0
        ? `Ninguna de las ${forbidden.length} frases prohibidas apareció.`
        : 'No hay frases prohibidas configuradas en la KB.'
      : `Aparecieron: ${hits.join(' | ')}`,
  });

  // 2. Claims — at least one allowed claim should be visible.
  const claims = parseStringArray(kb.claims).filter((c) => c !== '[COMPLETAR]');
  let claimsPass = true;
  let claimsDetail = 'No hay claims configurados; verificación omitida.';
  if (claims.length > 0) {
    const used = claims.filter((c) => texts.some((t) => t.includes(claimKeyword(c))));
    claimsPass = used.length > 0;
    claimsDetail = claimsPass
      ? `${used.length}/${claims.length} claims presentes en las muestras.`
      : `Ningún claim de marca (${claims.length} configurados) apareció en las muestras.`;
  }
  checklist.push({ label: 'Claims de marca', pass: claimsPass, detail: claimsDetail });

  // 3. Tone/substance — non-trivial length, no generic AI filler.
  const FILLER = ['en el mundo de hoy', 'en la era digital', 'en conclusión', 'como mencioné antes', 'espero que te sirva'];
  const fillerHits = texts.flatMap((t) => FILLER.filter((f) => t.includes(f)));
  const avgLength = texts.length > 0 ? texts.reduce((sum, t) => sum + t.length, 0) / texts.length : 0;
  const tonePass = texts.length > 0 && avgLength >= 60 && fillerHits.length === 0;
  checklist.push({
    label: 'Tono y sustancia',
    pass: tonePass,
    detail: tonePass
      ? `Longitud media ${Math.round(avgLength)} caracteres, sin relleno genérico.`
      : texts.length === 0
        ? 'No hay muestras para evaluar.'
        : fillerHits.length > 0
          ? `Relleno genérico detectado: ${[...new Set(fillerHits)].join(' | ')}`
          : `Contenido muy corto (media ${Math.round(avgLength)} caracteres).`,
  });

  // 4. Format sanity — samples exist and stay within sane bounds.
  const tooLong = samples.some((s) => (s || '').length > SAMPLE_MAX);
  const formatPass = samples.length > 0 && !tooLong;
  checklist.push({
    label: 'Formato y longitud',
    pass: formatPass,
    detail: formatPass ? `${samples.length} muestra(s) válidas.` : 'Faltan muestras o exceden el límite.',
  });

  if (!forbiddenPass) {
    // A forbidden phrase is a hard fail regardless of the rest.
    return { score: 0, checklist };
  }
  const score =
    (forbiddenPass ? 40 : 0) +
    (claimsPass ? 20 : 0) +
    (tonePass ? 20 : 0) +
    (formatPass ? 20 : 0);
  return { score, checklist };
}

/**
 * deriveTopic - Pick a plausible test topic from the KB identity.
 */
function deriveTopic(kb: BrandKnowledgeBase): string {
  const identity = (kb.identity || '').trim();
  if (!identity || identity === '[COMPLETAR]') return 'la propuesta de valor de la marca';
  return identity.split('.')[0].slice(0, 160) || 'la propuesta de valor de la marca';
}

/**
 * testPrompt - Generate two samples with a candidate prompt and score them.
 * @param companyId - Owning company (defaults to 1).
 * @param scope - Scope the prompt belongs to.
 * @param content - Candidate prompt text.
 * @returns Score, checklist and truncated samples.
 */
export async function testPrompt(
  companyId: number,
  scope: string,
  content: string
): Promise<{ success: true; score: number; checklist: ScoreCheck[]; samples: string[] } | { success: false; error: string }> {
  const kb = getBrandKnowledgeBase(companyId);
  if (!kb) {
    return { success: false, error: 'No hay base de conocimiento de marca para validar contra ella.' };
  }
  if (!content.trim()) {
    return { success: false, error: 'El prompt candidato está vacío.' };
  }
  const validScope = isValidScope(scope) ? scope : 'blog_seo';
  const topic = deriveTopic(kb);

  const samplePrompt = `Usá exactamente este prompt de sistema como identidad: entre comillas para referencia, pero actuá bajo sus reglas.
---
${content}
---
Generá AHORA 2 piezas de contenido de prueba para el ámbito "${validScope}" sobre el tema: ${topic}.
Separá las dos piezas con una línea que diga exactamente "=== MUESTRA 2 ===". No agregues explicaciones.`;

  const result = await generateContent({
    prompt: samplePrompt,
    system: 'Generás contenido de ejemplo siguiendo estrictamente el prompt de marca provisto. Respondés solo las piezas solicitadas.',
    temperature: 0.7,
    maxTokens: 3000,
  });
  if (!result.success || !result.text) {
    return { success: false, error: result.error || 'La LLM no devolvió contenido de prueba.' };
  }

  const parts = result.text.split(/===\s*MUESTRA 2\s*===/i);
  const samples = (parts.length > 1 ? [parts[0], parts.slice(1).join('=== MUESTRA 2 ===')] : [result.text])
    .map((s) => s.trim().slice(0, SAMPLE_MAX))
    .filter(Boolean);

  const { score, checklist } = scoreAgainstKb(samples, kb);
  return { success: true, score, checklist, samples };
}
