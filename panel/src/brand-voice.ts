import {
  db,
  createBrandVoiceProfile as dbCreateBrandVoiceProfile,
  getBrandVoiceProfile as dbGetBrandVoiceProfile,
  listBrandVoiceProfiles as dbListBrandVoiceProfiles,
  updateBrandVoiceProfile as dbUpdateBrandVoiceProfile,
  deleteBrandVoiceProfile as dbDeleteBrandVoiceProfile,
  setActiveBrandVoiceProfile as dbSetActiveBrandVoiceProfile,
  deactivateBrandVoiceProfile as dbDeactivateBrandVoiceProfile,
  getActiveBrandVoiceProfile as dbGetActiveBrandVoiceProfile,
  listApprovedExampleDrafts,
  type BrandVoiceProfile,
  type BrandVoiceProfileInput,
  type Draft,
} from './db';
import { remember, recall } from './memory';
import { generateContent } from './llm';
import type { GenerateOptions, GenerateResult } from './llm';

export type { BrandVoiceProfile, BrandVoiceProfileInput };

export {
  listApprovedExampleDrafts,
};

export function createBrandVoiceProfile(fields: BrandVoiceProfileInput): BrandVoiceProfile {
  return dbCreateBrandVoiceProfile(fields);
}

export function getBrandVoiceProfile(id: number, tenantId?: string): BrandVoiceProfile | undefined {
  return dbGetBrandVoiceProfile(id, tenantId);
}

export function listBrandVoiceProfiles(brandId?: number, tenantId?: string): BrandVoiceProfile[] {
  return dbListBrandVoiceProfiles(brandId, tenantId);
}

export function updateBrandVoiceProfile(id: number, fields: Partial<BrandVoiceProfileInput>, tenantId?: string): BrandVoiceProfile | undefined {
  return dbUpdateBrandVoiceProfile(id, fields, tenantId);
}

export function deleteBrandVoiceProfile(id: number, tenantId?: string): boolean {
  return dbDeleteBrandVoiceProfile(id, tenantId);
}

export function setActiveBrandVoiceProfile(id: number, brandId?: number): BrandVoiceProfile | undefined {
  return dbSetActiveBrandVoiceProfile(id, brandId);
}

export function deactivateBrandVoiceProfile(id: number): BrandVoiceProfile | undefined {
  return dbDeactivateBrandVoiceProfile(id);
}

export function getActiveBrandVoiceProfile(brandId?: number): BrandVoiceProfile | undefined {
  return dbGetActiveBrandVoiceProfile(brandId);
}

function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function getDraftsByIds(ids: number[]): Draft[] {
  if (!ids.length) return [];
  const uniqueIds = Array.from(new Set(ids.filter(id => Number.isFinite(id) && id > 0)));
  if (!uniqueIds.length) return [];
  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = db.prepare(`SELECT * FROM drafts WHERE id IN (${placeholders})`).all(...uniqueIds) as any[];
  return rows;
}

export function buildBrandVoicePrompt(profile: BrandVoiceProfile | number): string {
  const p = typeof profile === 'number' ? getBrandVoiceProfile(profile) : profile;
  if (!p) return '';

  const toneWords = parseJsonArray(p.tone_words);
  const forbiddenWords = parseJsonArray(p.forbidden_words);
  const slopTerms = parseJsonArray(p.slop_terms);
  const examplePhrases = parseJsonArray(p.example_phrases);
  const exampleDraftIds = parseJsonArray(p.example_drafts).map(Number).filter(Boolean);
  const drafts = getDraftsByIds(exampleDraftIds);

  const lines: string[] = [];
  lines.push('--- VOZ DE MARCA ---');
  lines.push(`Perfil: ${p.name}`);
  if (p.description?.trim()) lines.push(`Descripción: ${p.description.trim()}`);
  if (toneWords.length) lines.push(`Tono deseado: ${toneWords.join(', ')}.`);
  if (forbiddenWords.length) lines.push(`Palabras o expresiones a evitar: ${forbiddenWords.join(', ')}.`);
  if (slopTerms.length) lines.push(`Frases de IA genérica a evitar (slop): ${slopTerms.join(', ')}.`);
  if (examplePhrases.length) lines.push(`Frases representativas: ${examplePhrases.map(s => `"${s}"`).join('; ')}.`);
  if (drafts.length) {
    const draftSummaries = drafts
      .map(d => `- "${d.title}" (${d.status}${d.network ? `, ${d.network}` : ''})`)
      .join('\n');
    lines.push(`Borradores de referencia:\n${draftSummaries}`);
  }
  if (p.generated_rules?.trim()) {
    lines.push('Reglas generadas:');
    lines.push(p.generated_rules.trim());
  }
  lines.push('Aplicá estas reglas a todo el contenido que generes, manteniendo el tono y evitando las expresiones indicadas.');

  return lines.join('\n');
}

export interface AnalyzeResult {
  success: boolean;
  generatedRules: string;
  error?: string;
}

export async function analyzeDraftsForVoice(
  profileId: number,
  draftIds: number[],
  generateFn: (options: GenerateOptions) => Promise<GenerateResult> = generateContent,
): Promise<AnalyzeResult> {
  const profile = getBrandVoiceProfile(profileId);
  if (!profile) {
    return { success: false, generatedRules: '', error: 'Perfil no encontrado.' };
  }

  const drafts = getDraftsByIds(draftIds);
  if (!drafts.length) {
    return { success: false, generatedRules: '', error: 'No se encontraron borradores para analizar.' };
  }

  const examples = drafts.map(d => `TÍTULO: ${d.title}\nCONTENIDO:\n${d.content}`).join('\n\n---\n\n');
  const meanQuery = drafts.map(d => d.content).join(' ').slice(0, 500);
  let similarExamples = '';
  try {
    const recallResult = await recall(meanQuery, 'brand_voice_example', 3, { forContext: true });
    if (recallResult.success && recallResult.results.length) {
      similarExamples = recallResult.results
        .map(r => `EJEMPLO SIMILAR (${(r.similarity * 100).toFixed(0)}%):\n${r.content}`)
        .join('\n\n---\n\n');
    }
  } catch {
    // RAG is best-effort; continue without it.
  }

  const system = `Sos un analista de voz de marca. A partir de los borradores de ejemplo proporcionados, extraé una guía de estilo concisa.

Respondé **exclusivamente** con un objeto JSON válido sin comentarios ni metatexto, usando este schema:
{
  "tone_words": ["palabra1", "palabra2"],
  "forbidden_words": ["expresión1", "expresión2"],
  "example_phrases": ["frase representativa 1", "frase representativa 2"],
  "generated_rules": "Reglas narrativas detalladas, tono, estructura, longitud, CTA y cualquier patrón observado."
}

Reglas:
- No inventes reglas que no se observen en los ejemplos.
- Usá español neutro y profesional.
- Si no hay suficiente información para un campo, devolvé un array vacío o string vacío.`;

  const prompt = `Analizá los siguientes borradores aprobados y extraé la voz de marca.\n\n${examples}${similarExamples ? `\n\n--- EJEMPLOS SIMILARES DESDE MEMORIA ---\n\n${similarExamples}` : ''}`;

  const result = await generateFn({ prompt, system, maxTokens: 1500 });
  if (!result.success || !result.text) {
    return { success: false, generatedRules: '', error: result.error || 'No se pudo generar el análisis.' };
  }

  const raw = result.text.trim();
  let generatedRules = raw;
  let toneWords: string[] | undefined;
  let forbiddenWords: string[] | undefined;
  let examplePhrases: string[] | undefined;

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    if (typeof parsed.generated_rules === 'string') generatedRules = parsed.generated_rules;
    if (Array.isArray(parsed.tone_words)) toneWords = parsed.tone_words.map(String);
    if (Array.isArray(parsed.forbidden_words)) forbiddenWords = parsed.forbidden_words.map(String);
    if (Array.isArray(parsed.example_phrases)) examplePhrases = parsed.example_phrases.map(String);
  } catch {
    // Keep raw text as generated_rules if JSON parsing fails.
  }

  updateBrandVoiceProfile(profileId, {
    generated_rules: generatedRules,
    ...(toneWords !== undefined ? { tone_words: toneWords } : {}),
    ...(forbiddenWords !== undefined ? { forbidden_words: forbiddenWords } : {}),
    ...(examplePhrases !== undefined ? { example_phrases: examplePhrases } : {}),
  });

  return { success: true, generatedRules };
}

export async function storeBrandVoiceExample(draftId: number, content: string, metadata: Record<string, any> = {}): Promise<{ success: boolean; id?: number; error?: string }> {
  return remember('brand_voice_example', content, { draft_id: draftId, ...metadata });
}

export async function findSimilarBrandVoiceExamples(query: string, topK = 5): Promise<{ success: boolean; results: { id: number; content: string; similarity: number; metadata: Record<string, any> }[]; error?: string }> {
  return recall(query, 'brand_voice_example', topK, { forContext: true });
}
