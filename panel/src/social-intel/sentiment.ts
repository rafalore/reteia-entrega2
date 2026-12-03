import { generateContent, buildSystemPrompt } from '../llm';
import { getSocialInboxItemById, updateSocialInboxItem, type SocialInboxItem } from '../db';
import { logger } from '../logger';

export interface SentimentAnalysis {
  sentiment: 'positive' | 'neutral' | 'negative' | 'urgent';
  priority: 'low' | 'normal' | 'high' | 'critical';
  reasoning: string;
}

export function normalizeSentiment(value: string): SentimentAnalysis['sentiment'] {
  const v = value.toLowerCase();
  if (v.includes('urgent')) return 'urgent';
  if (v.includes('posit')) return 'positive';
  if (v.includes('negat')) return 'negative';
  return 'neutral';
}

export function normalizePriority(value: string): SentimentAnalysis['priority'] {
  const v = value.toLowerCase();
  if (v.includes('critical') || v.includes('critica')) return 'critical';
  if (v.includes('high') || v.includes('alta')) return 'high';
  if (v.includes('low') || v.includes('baja')) return 'low';
  return 'normal';
}

export async function analyzeSentimentForItem(
  item: SocialInboxItem,
  llmConfigId?: number
): Promise<SentimentAnalysis | null> {
  if (!item.content) return null;

  const promptName = 'sentiment_analyzer';
  const domainPrompt = `Analizá el siguiente mensaje recibido por ${item.channel}.

Autor: ${item.author_name || item.author_handle || 'desconocido'}
Tipo: ${item.item_type}
Contenido: """${item.content}"""

Respondé ÚNICAMENTE con el objeto JSON solicitado.`;

  try {
    const result = await generateContent({
      prompt: domainPrompt,
      system: buildSystemPrompt(),
      configId: llmConfigId,
      maxTokens: 300,
    });

    if (!result.success) {
      logger.warn('[sentiment] Error del LLM:', result.error);
      return null;
    }

    const text = result.text.trim().replace(/^```json\s*|\s*```$/g, '');
    const parsed = JSON.parse(text) as Partial<SentimentAnalysis>;
    return {
      sentiment: normalizeSentiment(parsed.sentiment || 'neutral'),
      priority: normalizePriority(parsed.priority || 'normal'),
      reasoning: parsed.reasoning || '',
    };
  } catch (err: any) {
    logger.warn('[sentiment] Error analizando sentimiento:', err.message);
    return null;
  }
}

export async function generateReplySuggestion(
  itemId: number,
  llmConfigId?: number
): Promise<{ success: boolean; reply?: string; error?: string }> {
  const item = getSocialInboxItemById(itemId);
  if (!item) {
    return { success: false, error: 'Item no encontrado' };
  }

  const promptName = 'reply_generator';
  const domainPrompt = `Generá una respuesta sugerida para este mensaje recibido por ${item.channel}.

Autor: ${item.author_name || item.author_handle || 'desconocido'}
Tipo: ${item.item_type}
Sentimiento detectado: ${item.sentiment || 'no analizado'}
Prioridad: ${item.priority || 'normal'}
Contenido: """${item.content || ''}"""

Respondé ÚNICAMENTE con el texto de respuesta sugerido.`;

  try {
    const result = await generateContent({
      prompt: domainPrompt,
      system: buildSystemPrompt(),
      configId: llmConfigId,
      maxTokens: 600,
    });

    if (!result.success) {
      return { success: false, error: result.error };
    }

    const reply = result.text.trim();
    updateSocialInboxItem(itemId, { suggested_reply: reply });
    return { success: true, reply };
  } catch (err: any) {
    logger.warn('[sentiment] Error generando reply:', err.message);
    return { success: false, error: err.message };
  }
}

export async function applySentimentToItem(
  item: SocialInboxItem,
  llmConfigId?: number
): Promise<SocialInboxItem> {
  const analysis = await analyzeSentimentForItem(item, llmConfigId);
  if (analysis) {
    updateSocialInboxItem(item.id, {
      sentiment: analysis.sentiment,
      priority: analysis.priority,
    });
    return {
      ...item,
      sentiment: analysis.sentiment,
      priority: analysis.priority,
    };
  }
  return item;
}
