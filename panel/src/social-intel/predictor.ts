import { db, getAppSetting } from '../db';
import { generateEmbedding } from '../embeddings';
import { generateContent } from '../llm';
import { engagementForMetric, getMetricForPublication } from './engine';
import type { PredictedPerformance, SocialIntelDraft } from './types';

export interface PredictorWeights {
  network: number;
  length: number;
  media: number;
  timing: number;
  topic: number;
  historical: number;
  similarity: number;
}

const DEFAULT_WEIGHTS: PredictorWeights = {
  network: 0.2,
  length: 0.18,
  media: 0.12,
  timing: 0.08,
  topic: 0.12,
  historical: 0.18,
  similarity: 0.12,
};

export interface PredictorModel {
  id: number;
  name: string;
  weights_json: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function getActivePredictorWeights(): PredictorWeights {
  try {
    const row = db.prepare(`
      SELECT weights_json FROM predictor_models WHERE is_active = 1 ORDER BY updated_at DESC LIMIT 1
    `).get() as { weights_json: string } | undefined;
    if (row?.weights_json) {
      const parsed = JSON.parse(row.weights_json) as Partial<PredictorWeights>;
      return { ...DEFAULT_WEIGHTS, ...parsed };
    }
  } catch {
    // fallthrough
  }
  return DEFAULT_WEIGHTS;
}

export function setActivePredictorWeights(name: string, weights: Partial<PredictorWeights>): void {
  const merged = { ...DEFAULT_WEIGHTS, ...weights };
  const json = JSON.stringify(merged);
  db.prepare(`
    UPDATE predictor_models SET is_active = 0 WHERE is_active = 1
  `).run();
  db.prepare(`
    INSERT INTO predictor_models (name, weights_json, is_active)
    VALUES (?, ?, 1)
  `).run(name || 'default', json);
}

function normalizeNetwork(channel: string): number {
  const weights: Record<string, number> = {
    linkedin_personal: 0.9,
    linkedin_page: 0.8,
    linkedin_community: 0.75,
    twitter: 0.7,
    facebook_page: 0.65,
    instagram: 0.85,
    bluesky: 0.6,
    tiktok: 0.95,
    pinterest: 0.7,
    google_business: 0.7,
    blog: 0.55,
  };
  return weights[channel] ?? 0.5;
}

function lengthFactor(text: string, channel: string): number {
  const len = text.length;
  switch (channel) {
    case 'twitter':
      return len >= 100 && len <= 280 ? 1 : len < 100 ? 0.8 : 0.6;
    case 'linkedin_personal':
    case 'linkedin_page':
    case 'linkedin_community':
      return len >= 300 && len <= 1500 ? 1 : len < 300 ? 0.75 : 0.8;
    case 'instagram':
    case 'facebook_page':
      return len >= 80 && len <= 400 ? 1 : len < 80 ? 0.85 : 0.75;
    case 'blog':
      return len >= 800 ? 1 : 0.7;
    default:
      return len >= 100 && len <= 800 ? 1 : 0.8;
  }
}

function mediaFactor(draft: SocialIntelDraft): number {
  if (draft.hero_image) return 1.1;
  if (draft.content_type === 'article') return 1;
  return 0.85;
}

function timingFactor(channel: string): number {
  const now = new Date();
  const hour = now.getHours();
  const day = now.getDay();
  let factor = 0.8;
  if (day >= 1 && day <= 5) {
    if (hour >= 9 && hour <= 11) factor = 1;
    if (hour >= 14 && hour <= 17) factor = 0.95;
  }
  if (channel === 'instagram' || channel === 'tiktok') {
    if (hour >= 19 && hour <= 22) factor = 1.05;
  }
  return factor;
}

function topicFactor(draft: SocialIntelDraft): number {
  if (!draft.keywords && !draft.target) return 0.7;
  const text = `${draft.keywords || ''} ${draft.target || ''}`.toLowerCase();
  // CW-99: términos de engagement genéricos, aplicables a cualquier rubro.
  // Deuda: reemplazar por temas aprendidos del histórico propio del tenant.
  const highPerfTopics = ['lanzamiento', 'novedad', 'oferta', 'guía', 'tutorial', 'tendencia', 'consejo', 'caso de éxito', 'comparativa', 'evento'];
  const matches = highPerfTopics.filter(t => text.includes(t));
  return 0.8 + Math.min(matches.length * 0.07, 0.2);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

interface PublicationEngagement {
  draftId: number;
  draftContent: string;
  draftKeywords: string;
  draftTarget: string;
  engagement: number;
  impressions: number;
}

function getRecentPublicationsWithMetrics(channel: string, days = 90): PublicationEngagement[] {
  const rows = db.prepare(`
    SELECT p.id as publication_id, p.draft_id, d.content, d.keywords, d.target, p.view_count
    FROM publications p
    JOIN drafts d ON d.id = p.draft_id
    WHERE p.status = 'success'
      AND p.channel = ?
      AND p.published_at >= datetime('now', '-${days} days')
    ORDER BY p.published_at DESC
  `).all(channel) as Array<{ publication_id: number; draft_id: number; content: string; keywords: string; target: string; view_count: number }>;

  const result: PublicationEngagement[] = [];
  for (const row of rows) {
    const metric = getMetricForPublication(row.publication_id, channel);
    const engagement = engagementForMetric(metric, channel);
    const impressions = Number((metric as any)?.impressions ?? (metric as any)?.reach ?? row.view_count ?? 0);
    result.push({
      draftId: row.draft_id,
      draftContent: row.content || '',
      draftKeywords: row.keywords || '',
      draftTarget: row.target || '',
      engagement,
      impressions,
    });
  }
  return result;
}

/**
 * Synchronous keyword-overlap similarity fallback used by predictPerformance.
 * Correlates with the embedding-based similarity computed in predictPerformanceAsync.
 */
function computeKeywordSimilarityFactor(draft: SocialIntelDraft, channel: string): number {
  const recent = getRecentPublicationsWithMetrics(channel, 90);
  if (recent.length < 3) return 1;

  const sorted = [...recent].sort((a, b) => b.engagement - a.engagement);
  const topCount = Math.max(1, Math.ceil(sorted.length * 0.2));
  const top = sorted.slice(0, topCount);

  const draftWords = new Set(
    `${draft.title || ''} ${draft.content || ''} ${draft.keywords || ''} ${draft.target || ''}`
      .toLowerCase()
      .split(/\W+/)
      .filter(w => w.length > 3)
  );
  if (draftWords.size === 0) return 1;

  const similarities = top.map(post => {
    const postWords = new Set(
      `${post.draftContent} ${post.draftKeywords} ${post.draftTarget}`
        .toLowerCase()
        .split(/\W+/)
        .filter(w => w.length > 3)
    );
    if (postWords.size === 0) return 0;
    const intersection = new Set([...draftWords].filter(w => postWords.has(w)));
    const union = new Set([...draftWords, ...postWords]);
    return intersection.size / union.size;
  });

  const avgSim = similarities.reduce((a, b) => a + b, 0) / similarities.length;
  return 0.8 + Math.min(Math.max(avgSim, 0), 1) * 0.4;
}

async function computeEmbeddingSimilarityFactor(draft: SocialIntelDraft, channel: string): Promise<number> {
  const recent = getRecentPublicationsWithMetrics(channel, 90);
  if (recent.length < 3) return 1;

  const sorted = [...recent].sort((a, b) => b.engagement - a.engagement);
  const topCount = Math.max(1, Math.ceil(sorted.length * 0.2));
  const top = sorted.slice(0, topCount);

  const draftText = `${draft.title || ''}\n${draft.content || ''}`;
  const draftEmbedding = await generateEmbedding(draftText);
  if (!draftEmbedding.success || !draftEmbedding.embedding.length) return 1;

  const similarities: number[] = [];
  for (const post of top) {
    const postEmbedding = await generateEmbedding(post.draftContent);
    if (postEmbedding.success && postEmbedding.embedding.length) {
      similarities.push(cosineSimilarity(draftEmbedding.embedding, postEmbedding.embedding));
    }
  }
  if (!similarities.length) return 1;
  const avgSim = similarities.reduce((a, b) => a + b, 0) / similarities.length;
  return 0.8 + Math.min(Math.max(avgSim, 0), 1) * 0.4;
}

function getSimilarDraftsHistoricalMetrics(draft: SocialIntelDraft, channel: string): { avgEngagement: number; avgImpressions: number; count: number } {
  const words = [
    ...(draft.keywords || '').toLowerCase().split(/\W+/).filter(w => w.length > 3),
    ...(draft.target || '').toLowerCase().split(/\W+/).filter(w => w.length > 3),
  ];
  if (!words.length) return { avgEngagement: 0, avgImpressions: 0, count: 0 };

  const similar = db.prepare(`
    SELECT DISTINCT p.id as publication_id
    FROM drafts d
    JOIN publications p ON p.draft_id = d.id
    WHERE p.status = 'success' AND p.channel = ?
      AND p.published_at >= datetime('now', '-90 days')
      AND (
        ${words.map(() => `lower(d.keywords) LIKE '%' || ? || '%'`).join(' OR ')}
        OR ${words.map(() => `lower(d.target) LIKE '%' || ? || '%'`).join(' OR ')}
      )
    LIMIT 50
  `).all(channel, ...words, ...words) as Array<{ publication_id: number }>;

  if (!similar.length) return { avgEngagement: 0, avgImpressions: 0, count: 0 };

  let totalEngagement = 0;
  let totalImpressions = 0;
  for (const row of similar) {
    const metric = getMetricForPublication(row.publication_id, channel);
    totalEngagement += engagementForMetric(metric, channel);
    totalImpressions += Number((metric as any)?.impressions ?? (metric as any)?.reach ?? 0);
  }
  return {
    avgEngagement: totalEngagement / similar.length,
    avgImpressions: totalImpressions / similar.length,
    count: similar.length,
  };
}

function computeHistoricalFactor(metrics: { avgEngagement: number; avgImpressions: number; count: number }): number {
  if (metrics.count === 0) return 1;
  const engagementFactor = Math.min(1 + metrics.avgEngagement / 40, 1.3);
  const impressionsFactor = metrics.avgImpressions > 0 ? Math.min(1 + metrics.avgImpressions / 5000, 1.2) : 1;
  const combined = engagementFactor * 0.7 + impressionsFactor * 0.3;
  return Math.max(0.8, Math.min(1.3, combined));
}

interface LlmPredictionResult {
  score: number;
  justification: string;
  suggestions: string[];
}

function parseLlmPredictionOutput(text: string): LlmPredictionResult | null {
  try {
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const cleaned = jsonMatch ? jsonMatch[1].trim() : text.trim();
    const parsed = JSON.parse(cleaned);
    if (typeof parsed.score === 'number' && Array.isArray(parsed.suggestions)) {
      return {
        score: Math.max(0, Math.min(100, parsed.score)),
        justification: String(parsed.justification || ''),
        suggestions: parsed.suggestions.map((s: any) => String(s)).filter(Boolean),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function buildLlmPrompt(draft: SocialIntelDraft, channel: string, factors: Record<string, number>): string {
  return `Actuá como asesor de contenido senior. Analizá el siguiente borrador y estimá su rendimiento en ${channel}.

Título: ${draft.title || '(sin título)'}
Tipo: ${draft.content_type}
Longitud: ${(draft.content || '').length} caracteres
Palabras clave: ${draft.keywords || '(ninguna)'}
Público objetivo: ${draft.target || '(no definido)'}
Incluye imagen hero: ${draft.hero_image ? 'sí' : 'no'}

Factores técnicos calculados por el panel (escala 0-1):
${Object.entries(factors).map(([k, v]) => `- ${k}: ${v.toFixed(3)}`).join('\n')}

Respondé EXCLUSIVAMENTE con un JSON válido con esta forma:
{
  "score": number, // 0-100
  "justification": "string",
  "suggestions": ["string", "string", "string"]
}

No agregues explicaciones fuera del JSON.`;
}

async function callLlmPredictor(draft: SocialIntelDraft, channel: string, factors: Record<string, number>, provider: 'ollama' | 'openrouter'): Promise<LlmPredictionResult | null> {
  const prompt = buildLlmPrompt(draft, channel, factors);
  const result = await generateContent({
    prompt,
    system: 'Sos un asesor de contenido conciso. Respondé solo JSON.',
    temperature: 0.3,
    maxTokens: 600,
    provider,
  });
  if (!result.success || !result.text) return null;
  return parseLlmPredictionOutput(result.text);
}

async function maybeLlmPrediction(
  draft: SocialIntelDraft,
  channel: string,
  factors: Record<string, number>
): Promise<{ llmFactor?: number; llmSuggestions?: string[]; llmJustification?: string }> {
  const ollamaEnabled = getAppSetting('predictor_ollama_enabled') === 'true';
  const openrouterEnabled = getAppSetting('predictor_openrouter_enabled') === 'true';

  if (!ollamaEnabled && !openrouterEnabled) return {};

  let llmResult: LlmPredictionResult | null = null;
  if (ollamaEnabled) {
    llmResult = await callLlmPredictor(draft, channel, factors, 'ollama');
  }
  if (!llmResult && openrouterEnabled) {
    llmResult = await callLlmPredictor(draft, channel, factors, 'openrouter');
  }
  if (!llmResult) return {};

  return {
    llmFactor: llmResult.score / 100,
    llmSuggestions: llmResult.suggestions.slice(0, 3),
    llmJustification: llmResult.justification,
  };
}

function generateRuleSuggestions(factors: { lf: number; mf: number; tf: number; tof: number; hf: number; sf: number }): string[] {
  const suggestions: string[] = [];
  if (factors.lf < 0.9) suggestions.push('Ajustá la longitud al rango óptimo del canal.');
  if (factors.mf <= 1) suggestions.push('Agregá una imagen o video para mejorar el engagement.');
  if (factors.tof < 0.9) suggestions.push('Incluí palabras clave alineadas con temas de alto rendimiento.');
  if (factors.sf < 0.95) suggestions.push('Revisá el tono y formato para acercarlo a los posts top recientes.');
  if (suggestions.length < 3) suggestions.push('Programá en horarios de mayor engagement histórico.');
  return suggestions.slice(0, 3);
}

/**
 * Synchronous predictor used by the existing /admin/api/social-intel/predict endpoint.
 * Includes rule baseline, historical regression and a keyword-overlap similarity fallback.
 */
export function predictPerformance(draft: SocialIntelDraft, channel: string): PredictedPerformance {
  const weights = getActivePredictorWeights();

  const nf = normalizeNetwork(channel);
  const lf = lengthFactor(draft.content || draft.title || '', channel);
  const mf = mediaFactor(draft);
  const tf = timingFactor(channel);
  const tof = topicFactor(draft);

  const historicalMetrics = getSimilarDraftsHistoricalMetrics(draft, channel);
  const hf = computeHistoricalFactor(historicalMetrics);
  const sf = computeKeywordSimilarityFactor(draft, channel);

  const raw =
    (nf * weights.network +
      lf * weights.length +
      mf * weights.media +
      tf * weights.timing +
      tof * weights.topic +
      hf * weights.historical +
      sf * weights.similarity) *
    100;
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  const reasons: string[] = [];
  if (nf >= 0.9) reasons.push('red con alto engagement histórico');
  if (lf < 0.9) reasons.push('longitud levemente fuera del óptimo');
  if (mf > 1) reasons.push('incluye imagen hero');
  if (tof > 0.9) reasons.push('palabras clave alineadas con temas de alto rendimiento');
  if (hf > 1.1) reasons.push('borradores similares tuvieron buen engagement');
  if (sf > 1.05) reasons.push('alta similitud con contenido top del último trimestre');
  else if (sf < 0.95) reasons.push('baja similitud con contenido top reciente');
  if (!reasons.length) reasons.push('estimación híbrida basada en reglas, histórico y similitud de contenido');

  return {
    score,
    justification: `Score ${score}/100: ${reasons.join(', ')}.`,
    factors: {
      networkFactor: nf,
      lengthFactor: lf,
      timingFactor: tf,
      mediaFactor: mf,
      topicFactor: tof,
      historicalFactor: hf,
      similarityFactor: sf,
    },
    suggestions: generateRuleSuggestions({ lf, mf, tf, tof, hf, sf }),
  };
}

/**
 * Async hybrid predictor with real embeddings and optional LLM scoring.
 * Call sites that need the full model should await this function.
 */
export async function predictPerformanceAsync(draft: SocialIntelDraft, channel: string): Promise<PredictedPerformance> {
  const weights = getActivePredictorWeights();

  const nf = normalizeNetwork(channel);
  const lf = lengthFactor(draft.content || draft.title || '', channel);
  const mf = mediaFactor(draft);
  const tf = timingFactor(channel);
  const tof = topicFactor(draft);

  const historicalMetrics = getSimilarDraftsHistoricalMetrics(draft, channel);
  const hf = computeHistoricalFactor(historicalMetrics);

  const [sf, llmInfo] = await Promise.all([
    computeEmbeddingSimilarityFactor(draft, channel),
    maybeLlmPrediction(draft, channel, {
      network: nf,
      length: lf,
      media: mf,
      timing: tf,
      topic: tof,
      historical: hf,
    }),
  ]);

  const baseFactors = {
    networkFactor: nf,
    lengthFactor: lf,
    timingFactor: tf,
    mediaFactor: mf,
    topicFactor: tof,
    historicalFactor: hf,
    similarityFactor: sf,
  };

  let raw =
    (nf * weights.network +
      lf * weights.length +
      mf * weights.media +
      tf * weights.timing +
      tof * weights.topic +
      hf * weights.historical +
      sf * weights.similarity) *
    100;

  let llmFactor: number | undefined;
  if (llmInfo.llmFactor !== undefined) {
    llmFactor = llmInfo.llmFactor;
    raw = raw * 0.8 + llmFactor * 100 * 0.2;
  }

  const score = Math.max(0, Math.min(100, Math.round(raw)));

  const reasons: string[] = [];
  if (nf >= 0.9) reasons.push('red con alto engagement histórico');
  if (lf < 0.9) reasons.push('longitud levemente fuera del óptimo');
  if (mf > 1) reasons.push('incluye imagen hero');
  if (tof > 0.9) reasons.push('palabras clave alineadas con temas de alto rendimiento');
  if (hf > 1.1) reasons.push('borradores similares tuvieron buen engagement');
  if (sf > 1.05) reasons.push('alta similitud con contenido top del último trimestre');
  else if (sf < 0.95) reasons.push('baja similitud con contenido top reciente');
  if (llmFactor !== undefined) reasons.push('ajustado por evaluación de modelo de lenguaje');
  if (!reasons.length) reasons.push('estimación híbrida basada en reglas, histórico, embeddings y LLM');

  const suggestions = (llmInfo.llmSuggestions && llmInfo.llmSuggestions.length)
    ? llmInfo.llmSuggestions.slice(0, 3)
    : generateRuleSuggestions({ lf, mf, tf, tof, hf, sf });

  return {
    score,
    justification: `Score ${score}/100: ${reasons.join(', ')}.${llmInfo.llmJustification ? ' ' + llmInfo.llmJustification : ''}`,
    factors: { ...baseFactors, llmFactor },
    suggestions,
  };
}
