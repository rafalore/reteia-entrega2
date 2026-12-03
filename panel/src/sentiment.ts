import { generateContent } from './llm';
import { logger } from './logger';

export type SentimentLabel = 'positive' | 'neutral' | 'negative' | 'unknown';

export interface SentimentResult {
  label: SentimentLabel;
  score: number;
}

interface CacheEntry {
  result: SentimentResult;
  at: number;
}

const CACHE = new Map<string, CacheEntry>();
const MAX_CACHE_SIZE = 500;
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24h

function normalizeLabel(value: string): SentimentLabel {
  const v = value.toLowerCase();
  if (v.includes('posit')) return 'positive';
  if (v.includes('negat')) return 'negative';
  if (v.includes('neutral')) return 'neutral';
  return 'unknown';
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(-1, Math.min(1, score));
}

function cacheKey(text: string): string {
  return text.trim().toLowerCase().slice(0, 500);
}

function getCached(text: string): SentimentResult | undefined {
  const key = cacheKey(text);
  const entry = CACHE.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    CACHE.delete(key);
    return undefined;
  }
  return entry.result;
}

function setCached(text: string, result: SentimentResult) {
  const key = cacheKey(text);
  if (CACHE.size >= MAX_CACHE_SIZE) {
    const first = CACHE.keys().next().value;
    if (first !== undefined) CACHE.delete(first);
  }
  CACHE.set(key, { result, at: Date.now() });
}

const POSITIVE_WORDS = [
  'bueno', 'buena', 'buenos', 'buenas', 'excelente', 'excelentes', 'gran', 'grandes',
  'mejor', 'mejores', 'fantástico', 'fantastica', 'fantástica', 'increíble', 'increible',
  'maravilloso', 'maravillosa', 'genial', 'geniales', 'positivo', 'positiva', 'positivos',
  'positivas', 'feliz', 'contento', 'contenta', 'encantado', 'encantada', 'satisfecho',
  'satisfecha', 'recomiendo', 'recomendable', 'amor', 'adoro', 'gracias', 'bravo',
  'perfecto', 'perfecta', 'ideal', 'excepcional', 'notable', 'top', 'bien',
];

const NEGATIVE_WORDS = [
  'malo', 'mala', 'malos', 'malas', 'pesimo', 'pésimo', 'pesima', 'pésima', 'horrible',
  'horribles', 'terrible', 'terribles', 'fatal', 'malo', 'deficiente', 'deficientes',
  'negativo', 'negativa', 'negativos', 'negativas', 'problema', 'problemas', 'error',
  'errores', 'falla', 'fallas', 'fallo', 'fallos', 'queja', 'quejas', 'reclamo',
  'reclamos', 'insatisfecho', 'insatisfecha', 'decepcionado', 'decepcionada', 'decepcionante',
  'fraude', 'estafa', 'engaño', 'engaños', 'odio', 'detesto', 'nunca', 'jamás', 'jamas',
  'lento', 'lenta', 'lentos', 'lentas', 'pésimo', 'pésima', 'pesimo', 'pesima',
];

function heuristicSentiment(text: string): SentimentResult {
  const lower = text.toLowerCase();
  let positive = 0;
  let negative = 0;
  for (const word of POSITIVE_WORDS) {
    if (lower.includes(word)) positive++;
  }
  for (const word of NEGATIVE_WORDS) {
    if (lower.includes(word)) negative++;
  }

  // Slightly weight word repeats by checking occurrences.
  const positiveRegex = new RegExp(`\\b(${POSITIVE_WORDS.join('|')})\\b`, 'gi');
  const negativeRegex = new RegExp(`\\b(${NEGATIVE_WORDS.join('|')})\\b`, 'gi');
  positive = Math.max(positive, (lower.match(positiveRegex) || []).length);
  negative = Math.max(negative, (lower.match(negativeRegex) || []).length);

  if (positive === 0 && negative === 0) {
    return { label: 'neutral', score: 0 };
  }

  const score = clampScore((positive - negative) / Math.max(positive, negative, 3));
  if (score > 0.15) return { label: 'positive', score };
  if (score < -0.15) return { label: 'negative', score };
  return { label: 'neutral', score };
}

function parseLlmSentiment(text: string): SentimentResult | null {
  try {
    const cleaned = text.trim().replace(/^```json\s*|\s*```$/g, '');
    const parsed = JSON.parse(cleaned);
    const label = normalizeLabel(String(parsed.label ?? parsed.sentiment ?? ''));
    const score = clampScore(Number(parsed.score ?? 0));
    return { label, score };
  } catch {
    return null;
  }
}

/**
 * Analiza el sentimiento de un texto.
 * Primero intenta un LLM configurado con un prompt muy corto; si falla o no hay
 * configuración, usa un puntaje heurístico por palabras clave. Los resultados se
 * cachean en memoria para evitar re-analizar el mismo texto.
 */
export async function analyzeSentiment(text: string): Promise<SentimentResult> {
  const input = (text || '').trim();
  if (!input) {
    return { label: 'unknown', score: 0 };
  }

  const cached = getCached(input);
  if (cached) return cached;

  const prompt = `Clasificá el sentimiento del siguiente texto en español. Respondé ÚNICAMENTE con un objeto JSON compacto con "label" (positive|neutral|negative) y "score" (número entre -1 y 1).

Texto: """${input.replace(/"/g, '"').slice(0, 1000)}"""`;

  try {
    const result = await generateContent({ prompt, maxTokens: 60, temperature: 0.1 });
    if (result.success && result.text) {
      const parsed = parseLlmSentiment(result.text);
      if (parsed) {
        setCached(input, parsed);
        return parsed;
      }
    }
    logger.warn('[sentiment] LLM no devolvió un JSON válido, usando fallback heurístico:', result.error);
  } catch (err: any) {
    logger.warn('[sentiment] Error llamando al LLM, usando fallback heurístico:', err.message);
  }

  const fallback = heuristicSentiment(input);
  setCached(input, fallback);
  return fallback;
}

/**
 * Fuerza el análisis heurístico sin llamar al LLM. Útil para tests o entornos
 * sin modelo configurado.
 */
export function analyzeSentimentHeuristic(text: string): SentimentResult {
  const input = (text || '').trim();
  if (!input) return { label: 'unknown', score: 0 };
  const result = heuristicSentiment(input);
  setCached(input, result);
  return result;
}
