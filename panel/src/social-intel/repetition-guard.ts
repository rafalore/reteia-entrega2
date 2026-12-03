/**
 * Protección anti-repetición de ángulos recientes.
 * Detecta si un tema propuesto es demasiado similar a contenido reciente en memoria.
 */
import { recall } from '../memory';
import { getPromptByName } from '../db';
import { generateContent, buildMasterSystemPrompt } from '../llm';
import { getBrand } from '../brand';

export interface SimilarTopic {
  id: number;
  content: string;
  similarity: number;
  metadata: Record<string, any>;
  source: string;
  ageDays: number;
}

export interface RepetitionCheckResult {
  hasRepetition: boolean;
  similar: SimilarTopic[];
  suggestedAngles?: string[];
  error?: string;
}

function daysSince(createdAt: string | number | Date): number {
  const then = new Date(createdAt).getTime();
  if (Number.isNaN(then)) return 0;
  return (Date.now() - then) / (1000 * 60 * 60 * 24);
}

export async function findSimilarRecentTopics(
  topic: string,
  keywords: string,
  days = 30,
  threshold = 0.85
): Promise<RepetitionCheckResult> {
  const query = [topic, keywords].filter(Boolean).join('. ');
  const [approved, generationTopics] = await Promise.all([
    recall(query, 'approved_draft', 20, { forContext: true }),
    recall(query, 'generation_topic', 20, { forContext: true }),
  ]);

  const all: SimilarTopic[] = [];
  const seenIds = new Set<string>();

  if (approved.success) {
    for (const r of approved.results) {
      const age = daysSince(r.metadata.created_at || r.metadata.summarized_at || new Date());
      if (age <= days && r.similarity >= threshold) {
        const key = `approved_${r.id}`;
        if (!seenIds.has(key)) {
          seenIds.add(key);
          all.push({ ...r, source: 'approved_draft', ageDays: age });
        }
      }
    }
  }

  if (generationTopics.success) {
    for (const r of generationTopics.results) {
      const age = daysSince(r.metadata.created_at || r.metadata.summarized_at || new Date());
      if (age <= days && r.similarity >= threshold) {
        const key = `topic_${r.id}`;
        if (!seenIds.has(key)) {
          seenIds.add(key);
          all.push({ ...r, source: 'generation_topic', ageDays: age });
        }
      }
    }
  }

  all.sort((a, b) => b.similarity - a.similarity);
  const similar = all.slice(0, 5);

  if (!similar.length) {
    return { hasRepetition: false, similar: [] };
  }

  const suggestedAngles = await suggestAlternativeAngles(topic, keywords, similar);
  return { hasRepetition: true, similar, suggestedAngles };
}

async function suggestAlternativeAngles(
  topic: string,
  keywords: string,
  similar: SimilarTopic[]
): Promise<string[]> {
  const promptTemplate = getPromptByName('repetition_guard');
  const system = buildMasterSystemPrompt();
  const brand = getBrand();

  const similarPostsBlock = similar
    .map((s, i) => `Similar #${i + 1} (${(s.similarity * 100).toFixed(0)}%): ${s.content.slice(0, 400)}`)
    .join('\n\n');

  const vars: Record<string, string> = {
    company_name: brand.company_name || 'la empresa',
    website_name: brand.website_name || '',
    topic,
    keywords,
    similar_posts: similarPostsBlock,
  };

  const prompt = interpolateTemplate(promptTemplate?.content || defaultRepetitionGuardPrompt(), vars);
  const result = await generateContent({ prompt, system });
  if (!result.success) {
    return defaultAngles(topic);
  }

  try {
    const parsed = JSON.parse(result.text.replace(/```json\s*|\s*```/g, '').trim());
    if (parsed && Array.isArray(parsed.suggestedAngles)) {
      return parsed.suggestedAngles.slice(0, 3);
    }
  } catch {
    // fallback silencioso
  }

  return defaultAngles(topic);
}

function defaultAngles(topic: string): string[] {
  return [
    `Enfoque práctico: cómo implementar "${topic}" paso a paso.`,
    `Enfoque de casos: historias reales y lecciones aprendidas sobre "${topic}".`,
    `Enfoque de tendencias: qué cambios recientes impactan "${topic}" y cómo prepararse.`,
  ];
}

function defaultRepetitionGuardPrompt(): string {
  return `Detectá si el tema "{{topic}}" se repite con los posts recientes. Si es así, sugerí 3 ángulos alternativos en español.

Posts similares:
{{similar_posts}}

Respondé ÚNICAMENTE con un objeto JSON: {"hasRepetition": boolean, "suggestedAngles": ["...", "...", "..."]}`;
}

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key) => vars[key] ?? '');
}
