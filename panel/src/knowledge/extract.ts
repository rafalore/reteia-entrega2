/**
 * extract.ts - Consolidate knowledge sources into the brand knowledge base.
 *
 * Gathers all `ready` knowledge sources for a company and asks the active
 * LLM (via generateContent, so the user's LLM config is respected) to merge
 * them into a single structured JSON knowledge base. The result is upserted
 * into `brand_knowledge_base` as a draft for human review.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  listKnowledgeSources,
  upsertBrandKnowledgeBase,
  getBrandKnowledgeBase,
  type BrandKnowledgeBase,
} from '../db';
import { generateContent } from '../llm';

/** Max characters of each source fed to the consolidation prompt. */
const SOURCE_CHUNK = 4000;

/** Max characters of the sources_summary column. */
const SUMMARY_MAX = 8000;

/**
 * parseJsonTolerant - Parse JSON out of noisy LLM output.
 * @description Strips markdown code fences and truncates any garbage before
 * the first `{` and after the last `}`. Pure and unit-testable.
 * @param text - Raw LLM output.
 * @returns Parsed value, or null when no JSON object is recoverable.
 */
export function parseJsonTolerant(text: string): Record<string, unknown> | null {
  if (!text) return null;
  let cleaned = text.trim();
  // Strip ```json / ``` fences.
  cleaned = cleaned.replace(/```(?:json)?\s*/gi, '').replace(/```\s*$/, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;
  const candidate = cleaned.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * buildConsolidationPrompt - Compose the Spanish consolidation user prompt.
 * @param sources - Ready knowledge sources.
 * @returns Prompt text instructing strict JSON output.
 */
function buildConsolidationPrompt(sources: { type: string; uri: string | null; text: string }[]): string {
  const chunks = sources
    .map((s, i) => `=== FUENTE ${i + 1} [${s.type}] ${s.uri || ''} ===\n${s.text.slice(0, SOURCE_CHUNK)}`)
    .join('\n\n');
  return `Sos un analista de marca. A partir de las siguientes fuentes reales de la empresa, consolidá una base de conocimiento de marca en JSON estricto.

REGLAS:
- Usá ÚNICAMENTE la información presente en las fuentes. No inventes datos.
- Si un dato no aparece en las fuentes, usá exactamente "[COMPLETAR]".
- "glossary" es un objeto {término: definición} con la jerga propia de la empresa.
- "forbidden_phrases" es un array de strings: frases que la marca jamás diría (recogelas de las fuentes si figuran, por ejemplo cosas que la empresa dice evitar o criticar).
- "claims" es un array de strings: afirmaciones verificables que la marca sí puede hacer.
- Respondé ÚNICAMENTE con el JSON, sin texto antes ni después, sin fences de markdown.

FORMATO EXACTO:
{
  "identity": "quién es la empresa, qué hace, historia, misión",
  "audience": "público objetivo, segmentos, buyer persona",
  "tone": "cómo habla la marca: registro, personalidad, ritmo",
  "differentiators": "qué la diferencia de la competencia",
  "glossary": {"término": "definición"},
  "forbidden_phrases": ["frase 1", "frase 2"],
  "claims": ["claim verificable 1", "claim 2"],
  "visual_style": "estilo visual de marca: colores, fotografía, composición"
}

FUENTES:
${chunks}`;
}

/** System prompt forcing JSON-only output from the provider. */
const EXTRACTION_SYSTEM_PROMPT =
  'Sos un extractor de conocimiento de marca. Respondés únicamente JSON válido, sin markdown, sin comentarios, sin texto fuera del objeto.';

/**
 * buildKnowledgeBase - Consolidate all ready sources into the brand KB.
 * @description Calls the active LLM with the consolidation prompt, parses
 * the JSON tolerantly and upserts the result into brand_knowledge_base with
 * status 'draft'. Never invents data: missing fields stay "[COMPLETAR]".
 * @param companyId - Owning company (defaults to 1).
 * @returns Structured result; on parse failure includes the raw LLM output.
 */
export async function buildKnowledgeBase(
  companyId = 1
): Promise<{ success: true; kb: BrandKnowledgeBase } | { success: false; error: string; raw?: string }> {
  const sources = listKnowledgeSources(companyId).filter((s) => s.status === 'ready' && s.extracted_text);
  if (sources.length === 0) {
    return { success: false, error: 'No hay fuentes listas (status=ready) para consolidar.' };
  }

  const summary = sources
    .map((s) => `[${s.type}] ${s.uri || ''}: ${(s.extracted_text || '').slice(0, 500)}`)
    .join('\n')
    .slice(0, SUMMARY_MAX);

  const result = await generateContent({
    prompt: buildConsolidationPrompt(sources.map((s) => ({ type: s.type, uri: s.uri, text: s.extracted_text || '' }))),
    system: EXTRACTION_SYSTEM_PROMPT,
    temperature: 0.2,
    maxTokens: 6000,
  });

  if (!result.success || !result.text) {
    return { success: false, error: result.error || 'La LLM no devolvió contenido.', raw: result.text };
  }

  const parsed = parseJsonTolerant(result.text);
  if (!parsed) {
    return {
      success: false,
      error: 'No se pudo parsear el JSON devuelto por la LLM. Revisá la salida cruda.',
      raw: result.text,
    };
  }

  const str = (v: unknown): string | undefined => {
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object') return JSON.stringify(v);
    return undefined;
  };

  const kb = upsertBrandKnowledgeBase(companyId, {
    identity: str(parsed.identity),
    audience: str(parsed.audience),
    tone: str(parsed.tone),
    differentiators: str(parsed.differentiators),
    glossary: str(parsed.glossary),
    forbidden_phrases: str(parsed.forbidden_phrases),
    claims: str(parsed.claims),
    visual_style: str(parsed.visual_style),
    sources_summary: summary,
    status: 'draft',
  });

  return { success: true, kb };
}

/**
 * getKnowledgeBase - Read the brand KB for a company (undefined if absent).
 */
export function getKnowledgeBase(companyId = 1): BrandKnowledgeBase | undefined {
  return getBrandKnowledgeBase(companyId);
}
