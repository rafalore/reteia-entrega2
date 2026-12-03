import { generateContent, buildSystemPrompt } from '../llm';
import { getPromptByName } from '../db';
import { getNetworkPerformance, rankNetworksByEngagement, generateWeeklySummary } from './engine';
import { analyzeTrends, getBestPostingTimes, getTrendingTopics } from './trends';
import { rankCreatives, rankCreativesByStyle, rankCreativesByRatio } from './creative-rank';
import type { Recommendation, ContentInsight } from './types';

export async function getRecommendations(
  objective?: string,
  channel?: string,
  limit = 5
): Promise<Recommendation[]> {
  const perf = getNetworkPerformance(30);
  const ranked = rankNetworksByEngagement(30);
  const trends = analyzeTrends(30);
  const bestTimes = channel ? getBestPostingTimes(channel) : getBestPostingTimes();
  const topics = getTrendingTopics(30);
  const creatives = rankCreatives(90);
  const styles = rankCreativesByStyle(90);
  const ratios = rankCreativesByRatio(90);

  const recommendations: Recommendation[] = [];

  // Recomendación por red con mejor engagement
  if (ranked.length && !channel) {
    const top = ranked[0];
    recommendations.push({
      type: 'format',
      title: `Priorizar ${top.channel}`,
      description: `Tiene el mejor engagement rate (${top.engagement_rate.toFixed(2)}%) en los últimos 30 días con ${top.total_posts} publicaciones.`,
      action: `channel=${top.channel}`,
    });
  }

  // Recomendaciones de temas
  for (const trend of trends.slice(0, 2)) {
    recommendations.push({
      type: 'topic',
      title: `Tema probado: ${trend.label}`,
      description: `${trend.count} publicaciones similares con engagement promedio ${trend.avgEngagement.toFixed(1)}.`,
      action: `topic=${encodeURIComponent(trend.label)}&keywords=${encodeURIComponent(trend.keywords.join(', '))}`,
    });
  }

  // Recomendaciones de horario
  if (bestTimes.length) {
    const slot = bestTimes[0];
    recommendations.push({
      type: 'timing',
      title: `Mejor horario: ${slot.label}`,
      description: `Engagement promedio ${slot.avgEngagement.toFixed(1)} en ${slot.postCount} publicaciones.`,
      action: `best_time=${slot.dayOfWeek}-${slot.hour}`,
    });
  }

  // Recomendaciones de creativo
  if (creatives.length) {
    const topCreative = creatives[0];
    recommendations.push({
      type: 'creative',
      title: 'Estilo de imagen con mejor rendimiento',
      description: `El prompt "${topCreative.prompt?.slice(0, 80) || 'sin prompt'}..." tuvo score ${topCreative.score}.`,
      action: `creative_style=${encodeURIComponent(styles[0]?.style || 'mixto')}`,
    });
  }

  // Recomendación de proporción
  if (ratios.length) {
    const topRatio = ratios[0];
    recommendations.push({
      type: 'creative',
      title: `Proporción recomendada: ${topRatio.ratio}`,
      description: `Score promedio ${topRatio.avgScore.toFixed(1)} en ${topRatio.count} creativos.`,
      action: `ratio=${encodeURIComponent(topRatio.ratio)}`,
    });
  }

  // Recomendación de público
  if (topics.length) {
    const audienceHints = topics.slice(0, 3).map(t => t.keyword).join(', ');
    recommendations.push({
      type: 'audience',
      title: 'Público objetivo sugerido',
      description: `Audiencias interesadas en: ${audienceHints}.`,
      action: `target=${encodeURIComponent(`Profesionales interesados en ${audienceHints}`)}`,
    });
  }

  // Llamada al LLM para enriquecer con hooks/ejemplos
  const promptTemplate = getPromptByName('social_intel_recommender')?.content;
  if (promptTemplate) {
    const context = buildRecommendationContext(perf, trends, bestTimes, topics, creatives, styles, ratios, objective, channel);
    const system = buildSystemPrompt(promptTemplate);
    const result = await generateContent({ prompt: context, system, maxTokens: 1200, temperature: 0.7 });
    if (result.success) {
      const llmRecs = parseLlmRecommendations(result.text, channel);
      recommendations.push(...llmRecs);
    }
  }

  return recommendations.slice(0, limit);
}

function buildRecommendationContext(
  perf: ReturnType<typeof getNetworkPerformance>,
  trends: ReturnType<typeof analyzeTrends>,
  bestTimes: ReturnType<typeof getBestPostingTimes>,
  topics: ReturnType<typeof getTrendingTopics>,
  creatives: ReturnType<typeof rankCreatives>,
  styles: ReturnType<typeof rankCreativesByStyle>,
  ratios: ReturnType<typeof rankCreativesByRatio>,
  objective?: string,
  channel?: string
): string {
  return `Generá recomendaciones accionables de contenido para redes sociales.

Objetivo del usuario: ${objective || 'mejorar engagement y consistencia'}${channel ? `\nRed objetivo: ${channel}` : ''}

Contexto de rendimiento (últimos 30 días):
${perf.map(p => `- ${p.channel}: ${p.total_posts} posts, engagement ${p.engagement_rate.toFixed(2)}%, crecimiento ${p.growth_rate.toFixed(1)}%`).join('\n')}

Tendencias detectadas:
${trends.slice(0, 5).map(t => `- ${t.label} (${t.count} posts, engagement ${t.avgEngagement.toFixed(1)})`).join('\n')}

Mejores horarios:
${bestTimes.slice(0, 5).map(t => `- ${t.label}: ${t.avgEngagement.toFixed(1)}`).join('\n')}

Topics trending:
${topics.slice(0, 5).map(t => `- ${t.keyword} (${t.count} posts)`).join('\n')}

Creativos mejor rankeados:
${creatives.slice(0, 3).map(c => `- ${c.network}: score ${c.score}, prompt "${c.prompt?.slice(0, 60) || ''}..."`).join('\n')}

Estilos y proporciones:
${styles.slice(0, 3).map(s => `- ${s.style}: score ${s.avgScore.toFixed(1)}`).join('\n')}
${ratios.slice(0, 3).map(r => `- ${r.ratio}: score ${r.avgScore.toFixed(1)}`).join('\n')}

Respondé ÚNICAMENTE con un array JSON de objetos con este formato:
[{"type": "topic|format|timing|creative|audience", "title": "...", "description": "...", "action": "query-string opcional", "example": "texto corto opcional"}]
No incluyas explicaciones fuera del JSON.`;
}

function parseLlmRecommendations(text: string, channel?: string): Recommendation[] {
  try {
    const cleaned = text.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(r => r && typeof r.title === 'string' && typeof r.description === 'string')
      .map(r => ({
        type: ['topic', 'format', 'timing', 'creative', 'audience'].includes(r.type) ? r.type : 'topic',
        channel,
        title: r.title,
        description: r.description,
        action: r.action,
        example: r.example,
      }));
  } catch {
    return [];
  }
}

export function buildRecommendationInsights(objective?: string, channel?: string): ContentInsight[] {
  return [
    {
      type: 'recommendation',
      channel,
      title: 'Recomendaciones generadas por IA',
      description: `Basadas en métricas de ${channel || 'todas las redes'} para el objetivo: ${objective || 'mejorar engagement'}.`,
      data_json: JSON.stringify({ objective, channel }),
    },
  ];
}
