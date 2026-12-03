import { generateContent } from './llm';
import { getBrand } from './brand';
import {
  db,
  createHashtag,
  listHashtags,
  searchHashtags,
  incrementHashtagUsage,
  type HashtagBank,
  type HashtagCategory,
} from './db';

export interface SuggestHashtagsInput {
  content?: string;
  keywords?: string;
  network?: string;
  country?: string;
  count?: number;
  competitors?: string[];
  audience?: string;
  useLlm?: boolean;
  // CW-100: tenant dueño del banco. Obligatorio (fail-closed, src/tenant.ts).
  tenantId: string;
}

export interface SuggestedHashtag {
  tag: string;
  category: HashtagCategory;
  source: 'bank' | 'llm' | 'content' | 'brand';
  score: number;
}

const DEFAULT_CATEGORIES: HashtagCategory[] = ['branded', 'niche', 'trending', 'location', 'community'];

const NETWORK_DEFAULTS: Record<string, { idealCount: number; maxLength: number; preferBranded: boolean }> = {
  linkedin: { idealCount: 3, maxLength: 5, preferBranded: true },
  twitter: { idealCount: 2, maxLength: 3, preferBranded: false },
  facebook: { idealCount: 3, maxLength: 5, preferBranded: true },
  instagram: { idealCount: 8, maxLength: 15, preferBranded: false },
  bluesky: { idealCount: 4, maxLength: 6, preferBranded: false },
  tiktok: { idealCount: 5, maxLength: 8, preferBranded: false },
  pinterest: { idealCount: 5, maxLength: 8, preferBranded: true },
  google_business: { idealCount: 3, maxLength: 5, preferBranded: true },
  youtube: { idealCount: 8, maxLength: 12, preferBranded: false },
  threads: { idealCount: 4, maxLength: 6, preferBranded: false },
  blog: { idealCount: 4, maxLength: 6, preferBranded: true },
};

export function extractHashtagsFromContent(content?: string): string[] {
  if (!content) return [];
  const matches = content.match(/#[a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ_]+/g) || [];
  return [...new Set(matches.map(m => m.slice(1).toLowerCase()))];
}

export function scoreHashtagsForNetwork(
  tags: SuggestedHashtag[],
  network = 'linkedin'
): SuggestedHashtag[] {
  const cfg = NETWORK_DEFAULTS[network] || NETWORK_DEFAULTS.linkedin;
  const scored = tags.map(t => {
    let score = t.score;
    const lengthPenalty = t.tag.length > 18 ? 0.15 : 0;
    const brandedBoost = cfg.preferBranded && t.category === 'branded' ? 0.25 : 0;
    const networkBoost = t.source === 'bank' ? 0.1 : 0;
    score = Math.max(0, Math.min(1, score + brandedBoost + networkBoost - lengthPenalty));
    return { ...t, score };
  });
  return scored.sort((a, b) => b.score - a.score);
}

function parseLlmHashtags(text: string): SuggestedHashtag[] {
  const lines = text.split(/\n+/);
  const result: SuggestedHashtag[] = [];
  for (const line of lines) {
    const match = line.match(/#?([a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ_]+)\s*[-:]\s*(branded|niche|trending|location|community)(?:\s*[-:]\s*([0-9.]+))?/);
    if (match) {
      const tag = match[1].toLowerCase();
      const category = match[2] as HashtagCategory;
      const score = parseFloat(match[3] || '0.7');
      result.push({ tag, category, source: 'llm', score: Number.isFinite(score) ? score : 0.7 });
    }
  }
  return result;
}

async function suggestWithLlm(input: SuggestHashtagsInput): Promise<SuggestedHashtag[]> {
  const network = input.network || 'linkedin';
  const cfg = NETWORK_DEFAULTS[network] || NETWORK_DEFAULTS.linkedin;
  const count = Math.min(cfg.maxLength, Math.max(cfg.idealCount, input.count ?? cfg.idealCount));
  const prompt = `Sugerí ${count} hashtags en español para un post de ${network}.

Tema/keywords: ${input.keywords || ''}
Público: ${input.audience || 'general'}
País/idioma: ${input.country || 'both'}
${input.competitors?.length ? `Competidores a considerar: ${input.competitors.join(', ')}` : ''}

Reglas:
- Categorías permitidas: branded, niche, trending, location, community.
- Devolvé una lista con formato: #tag - categoría - score (0.0 a 1.0)
- Que sean relevantes, sin spam, en español neutro.
- No incluyas explicaciones, solo la lista.`;

  const result = await generateContent({ prompt, maxTokens: 600 });
  if (!result.success) return [];
  return parseLlmHashtags(result.text);
}

function normalizeKeyword(k: string): string {
  return k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

/**
 * @summary Tags branded derivados de la brand config del tenant (CW-100).
 *
 * No vienen de seeds globales: se calculan desde company_name / website_name
 * de getBrand(). Sin brand config cargada devuelve [] (nada genérico).
 */
export function getBrandedTagsFromConfig(): Array<{ tag: string; score: number }> {
  const brand = getBrand();
  const tags: Array<{ tag: string; score: number }> = [];
  const seen = new Set<string>();
  for (const raw of [brand.company_name, brand.website_name]) {
    const slug = normalizeKeyword(raw || '');
    if (slug.length >= 3 && !seen.has(slug)) {
      seen.add(slug);
      tags.push({ tag: slug, score: 0.95 });
    }
  }
  return tags;
}

function matchesKeywords(tag: string, keywords: string): boolean {
  if (!keywords) return true;
  const parts = keywords.split(/[,;]+/).map(k => normalizeKeyword(k)).filter(Boolean);
  if (!parts.length) return true;
  const tagNorm = normalizeKeyword(tag);
  return parts.some(k => tagNorm.includes(k) || k.includes(tagNorm));
}

export async function suggestHashtags(input: SuggestHashtagsInput): Promise<SuggestedHashtag[]> {
  const network = (input.network || 'linkedin').toLowerCase();
  const country = (input.country || 'both').toLowerCase();
  const cfg = NETWORK_DEFAULTS[network] || NETWORK_DEFAULTS.linkedin;
  const desiredCount = Math.min(cfg.maxLength, Math.max(cfg.idealCount, input.count ?? cfg.idealCount));

  const existing = extractHashtagsFromContent(input.content).map(tag => ({
    tag,
    category: 'community' as HashtagCategory,
    source: 'content' as const,
    score: 0.9,
  }));

  const keywordTerms = (input.keywords || '').split(/[,;]+/).map(k => k.trim()).filter(Boolean);

  // CW-100: branded tags desde la brand config del tenant (no de seeds globales).
  const fromBrand: SuggestedHashtag[] = getBrandedTagsFromConfig().map(b => ({
    tag: b.tag,
    category: 'branded' as HashtagCategory,
    source: 'brand' as const,
    score: b.score,
  }));

  const fromBank: SuggestedHashtag[] = [];
  const bankHits = listHashtags({ network, country, activeOnly: true, limit: 200, tenantId: input.tenantId });
  for (const h of bankHits) {
    if (matchesKeywords(h.tag, input.keywords || '') || keywordTerms.some(k => input.content?.toLowerCase().includes(k))) {
      fromBank.push({
        tag: h.tag,
        category: h.category,
        source: 'bank',
        score: Math.min(1, h.score + Math.min(0.2, h.usage_count * 0.01)),
      });
    }
  }

  if (keywordTerms.length) {
    for (const term of keywordTerms) {
      const hits = searchHashtags(term, { network, country, activeOnly: true, limit: 20, tenantId: input.tenantId });
      for (const h of hits) {
        if (!fromBank.some(b => b.tag === h.tag)) {
          fromBank.push({
            tag: h.tag,
            category: h.category,
            source: 'bank',
            score: Math.min(1, h.score + Math.min(0.2, h.usage_count * 0.01)),
          });
        }
      }
    }
  }

  let llmSuggestions: SuggestedHashtag[] = [];
  if (input.useLlm !== false) {
    try {
      llmSuggestions = await suggestWithLlm(input);
    } catch {
      // Fallback silencioso a banco local
    }
  }

  const merged = new Map<string, SuggestedHashtag>();
  for (const item of [...existing, ...fromBrand, ...fromBank, ...llmSuggestions]) {
    const normalized = item.tag.toLowerCase().replace(/^#+/, '');
    const current = merged.get(normalized);
    if (!current || item.score > current.score) {
      merged.set(normalized, { ...item, tag: normalized });
    }
  }

  const scored = scoreHashtagsForNetwork([...merged.values()], network);
  const result = scored.slice(0, desiredCount);

  for (const item of result) {
    // CW-100: los tags branded de brand config no se persisten en el banco:
    // se derivan del tenant en cada corrida, así siempre reflejan la config actual.
    if (item.source === 'brand') continue;
    try {
      const existing = db.prepare("SELECT id FROM hashtag_bank WHERE tag = ? AND network = 'all' AND tenant_id = ?").get(item.tag, input.tenantId) as { id: number } | undefined;
      if (existing) {
        incrementHashtagUsage(existing.id, input.tenantId);
      } else {
        const saved = createHashtag({
          tag: item.tag,
          category: item.category,
          network,
          country,
          score: item.score,
          isActive: true,
          tenantId: input.tenantId,
        });
        incrementHashtagUsage(saved.id, input.tenantId);
      }
    } catch {
      // Ignorar duplicados o errores de DB
    }
  }

  return result;
}
