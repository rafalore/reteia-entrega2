import { generateContent, buildSystemPrompt } from './llm';
import { getPromptByName, db } from './db';
import type { AdCreative, Ad } from './db';
import type { GenerateResult, GenerateOptions } from './llm';

type GenerateContentFn = (options: GenerateOptions) => Promise<GenerateResult>;
let generateContentImpl: GenerateContentFn = generateContent;

/**
 * Replaces the default LLM generation implementation (used for testing).
 * @param fn - Function to use for generateContent calls.
 */
export function __setGenerateContent(fn: GenerateContentFn) {
  generateContentImpl = fn;
}

/**
 * Restores the default LLM generation implementation.
 */
export function __resetGenerateContent() {
  generateContentImpl = generateContent;
}

function callLlm(prompt: string, system?: string, temperature = 0.5, maxTokens = 1200): Promise<GenerateResult> {
  return generateContentImpl({ prompt, system, temperature, maxTokens });
}

function adsSystemPrompt(domainInstruction: string, extraContext?: Record<string, string>): string {
  const communityMaster = getPromptByName('community_master')?.content || '';
  return buildSystemPrompt(`${communityMaster}\n\n${domainInstruction}`.trim(), extraContext);
}

function safeJsonParse<T>(text: string | undefined | null, fallback: T): T {
  if (!text) return fallback;
  try {
    const cleaned = text.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    return parsed as T;
  } catch {
    return fallback;
  }
}

export interface SuggestedCampaignInputs {
  objective: string;
  budget: number;
  audience: Record<string, unknown>;
  creativeAngles: string[];
}

/**
 * Asks the LLM to suggest campaign inputs (objective, budget, audience, creative angles)
 * based on sector, business goal and previous organic campaigns.
 * @param sector - Industry or vertical of the advertiser.
 * @param goal - Business goal the campaign should achieve.
 * @param pastCampaigns - List of previous campaign texts used as tone/reference.
 * @param audienceHint - Optional additional audience description.
 * @returns Suggested campaign objective, budget, audience and creative angles.
 */
export async function suggestAdsCampaignInputs(
  sector: string,
  goal: string,
  pastCampaigns: string[],
  audienceHint?: string
): Promise<SuggestedCampaignInputs> {
  const system = adsSystemPrompt(
    `Sos un experto en planificación de campañas publicitarias digitales. Respondé ÚNICAMENTE con un objeto JSON válido sin metatexto, sin explicaciones y sin markdown.`,
    { sector, goal }
  );

  const pastBlock = pastCampaigns.length
    ? `Campañas orgánicas previas (usalas como referencia de tono y público):\n${pastCampaigns.map((c, i) => `${i + 1}. ${c}`).join('\n')}`
    : 'No hay campañas previas disponibles.';

  const prompt = `Recomendá una campaña de ads para una empresa del sector "${sector}" cuyo objetivo de negocio es "${goal}".
${pastBlock}
Público objetivo adicional: ${audienceHint || 'No especificado'}.

Devolvé un JSON con esta forma exacta:
{
  "objective": "awareness|traffic|engagement|leads|sales|app_installs",
  "budget": 1500,
  "audience": {
    "age_min": 25,
    "age_max": 55,
    "gender": "all",
    "interests": ["marketing digital", "tecnología"],
    "locations": ["Argentina", "Paraguay"],
    "language": "es"
  },
  "creativeAngles": ["ángulo 1", "ángulo 2", "ángulo 3"]
}

Reglas:
- El presupuesto debe ser un número entero razonable en la moneda local (ARS/PYG/USD según contexto).
- Los creativeAngles deben ser 3 propuestas de mensaje/creativo distintas.
- No incluyas texto fuera del JSON.`;

  const res = await callLlm(prompt, system, 0.4, 1400);
  const parsed = safeJsonParse<SuggestedCampaignInputs>(res.text, {
    objective: 'awareness',
    budget: 1500,
    audience: {
      age_min: 25,
      age_max: 55,
      gender: 'all',
      interests: ['marketing digital'],
      locations: ['Argentina'],
      language: 'es',
    },
    creativeAngles: ['Beneficio principal del producto/servicio', 'Testimonio o caso de éxito', 'Oferta por tiempo limitado'],
  });

  return {
    objective: String(parsed.objective || 'awareness'),
    budget: Number(parsed.budget) || 1500,
    audience: typeof parsed.audience === 'object' && parsed.audience !== null ? (parsed.audience as Record<string, unknown>) : {},
    creativeAngles: Array.isArray(parsed.creativeAngles) ? parsed.creativeAngles.map(String) : ['Variante A', 'Variante B', 'Variante C'],
  };
}

export interface AudienceSegmentSuggestion {
  targeting: Record<string, unknown>;
  estimatedReach?: string;
  reasoning?: string;
}

/**
 * Asks the LLM to recommend an audience segment tailored to a given ad network.
 * @param goal - Campaign business goal.
 * @param sector - Industry or vertical.
 * @param network - Target ad network (e.g. meta_ads, linkedin_ads).
 * @returns Audience targeting spec, estimated reach and reasoning.
 */
export async function suggestAudienceSegment(
  goal: string,
  sector: string,
  network: string
): Promise<AudienceSegmentSuggestion> {
  const system = adsSystemPrompt(
    `Sos un experto en segmentación de audiencias para publicidad pagada. Respondé ÚNICAMENTE con un objeto JSON válido.`,
    { goal, sector, network }
  );

  const prompt = `Sugerí una segmentación de audiencia para una campaña de "${network}" del sector "${sector}" con objetivo "${goal}".

Devolvé un JSON con esta forma exacta:
{
  "targeting": {
    "age_min": 25,
    "age_max": 55,
    "gender": "all",
    "interests": ["interés 1", "interés 2"],
    "behaviors": [],
    "locations": ["Argentina"],
    "languages": ["es"],
    "custom_audiences": [],
    "exclusions": []
  },
  "estimatedReach": "10.000 - 50.000 personas",
  "reasoning": "Breve justificación de por qué esta audiencia tiene sentido."
}

Reglas:
- Adaptá los campos a la red "${network}" (meta_ads, linkedin_ads, x_ads, tiktok_ads, pinterest_ads).
- No incluyas texto fuera del JSON.`;

  const res = await callLlm(prompt, system, 0.4, 1000);
  const parsed = safeJsonParse<AudienceSegmentSuggestion>(res.text, {
    targeting: {
      age_min: 25,
      age_max: 55,
      gender: 'all',
      interests: ['marketing digital'],
      behaviors: [],
      locations: ['Argentina'],
      languages: ['es'],
      custom_audiences: [],
      exclusions: [],
    },
    estimatedReach: 'Estimación no disponible',
    reasoning: 'Segmentación genérica por defecto.',
  });

  return {
    targeting: typeof parsed.targeting === 'object' && parsed.targeting !== null ? (parsed.targeting as Record<string, unknown>) : {},
    estimatedReach: String(parsed.estimatedReach || 'Estimación no disponible'),
    reasoning: String(parsed.reasoning || ''),
  };
}

export interface AdVariantSuggestion {
  name: string;
  title: string;
  body: string;
  callToAction: string;
  angle: string;
}

/**
 * Generates A/B test variants for an existing ad creative using the LLM.
 * @param baseCreative - Original creative to use as reference.
 * @param count - Number of variants to generate (default 2).
 * @returns Array of suggested ad variants with title, body, CTA and angle.
 */
export async function generateAdVariants(baseCreative: AdCreative, count = 2): Promise<AdVariantSuggestion[]> {
  const system = adsSystemPrompt(
    `Sos un copywriter especializado en creatividades publicitarias. Generá variantes para test A/B. Respondé ÚNICAMENTE con un array JSON válido.`,
    { network: baseCreative.network || 'meta_ads' }
  );

  const prompt = `A partir del siguiente creativo base, generá ${count} variantes para un test A/B de anuncios.

Creativo base:
- Nombre: ${baseCreative.name}
- Título: ${baseCreative.title || '(sin título)'}
- Body: ${baseCreative.body || '(sin body)'}
- Call to action: ${baseCreative.call_to_action || '(sin CTA)'}
- Red: ${baseCreative.network || 'meta_ads'}

Devolvé un array JSON con esta forma exacta:
[
  {
    "name": "Variante 1 - Beneficio",
    "title": "Título variante",
    "body": "Texto principal variante",
    "callToAction": "Ver más",
    "angle": "qué se cambió y por qué"
  }
]

Reglas:
- Cada variante debe ser distinta en ángulo, titular o CTA.
- Mantené coherencia con la marca y el mensaje base.
- No incluyas texto fuera del JSON.`;

  const res = await callLlm(prompt, system, 0.7, 1400);
  const parsed = safeJsonParse<AdVariantSuggestion[]>(res.text, []);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return Array.from({ length: Math.max(1, count) }).map((_, i) => ({
      name: `Variante ${i + 1}`,
      title: baseCreative.title || `Título variante ${i + 1}`,
      body: baseCreative.body || `Body variante ${i + 1}`,
      callToAction: baseCreative.call_to_action || 'Ver más',
      angle: `Variante generada por defecto ${i + 1}`,
    }));
  }

  return parsed.slice(0, count).map((v) => ({
    name: String(v.name || `Variante`),
    title: String(v.title || baseCreative.title || ''),
    body: String(v.body || baseCreative.body || ''),
    callToAction: String(v.callToAction || baseCreative.call_to_action || 'Ver más'),
    angle: String(v.angle || ''),
  }));
}

export interface AdRecommendation {
  type: 'underperforming' | 'top_opportunity' | 'budget_shift';
  adId: number;
  adName: string;
  campaignId: number;
  campaignName: string;
  metricValue?: number;
  metricLabel?: string;
  suggestion: string;
}

/**
 * Builds data-driven optimization recommendations by analysing active ads metrics
 * from the last 14 days.
 * @param limit - Maximum number of recommendations to return.
 * @param tenantId - Tenant filter; undefined only for the owner (sees all tenants).
 * @returns List of recommendations such as underperforming ads, top opportunities
 *          and suggested budget shifts across campaigns.
 */
export function getAdsRecommendations(limit = 20, tenantId?: string): AdRecommendation[] {
  const since = new Date();
  since.setDate(since.getDate() - 14);
  const sinceStr = since.toISOString().split('T')[0];

  const activeAds = db.prepare(`
    SELECT ads.id, ads.name, ads.ad_set_id, ad_sets.campaign_id, ad_campaigns.name as campaign_name
    FROM ads
    JOIN ad_sets ON ad_sets.id = ads.ad_set_id
    JOIN ad_campaigns ON ad_campaigns.id = ad_sets.campaign_id
    WHERE ads.status = 'active'${tenantId ? ' AND ads.tenant_id = ?' : ''}
  `).all(...(tenantId ? [tenantId] : [])) as Array<{ id: number; name: string; ad_set_id: number; campaign_id: number; campaign_name: string }>;

  const recommendations: AdRecommendation[] = [];

  for (const ad of activeAds) {
    const metrics = db.prepare(`
      SELECT
        COALESCE(SUM(impressions), 0) as impressions,
        COALESCE(SUM(clicks), 0) as clicks,
        COALESCE(SUM(spend), 0) as spend,
        COALESCE(SUM(conversions), 0) as conversions
      FROM ad_metrics
      WHERE ad_id = ? AND metric_date >= ?
    `).get(ad.id, sinceStr) as { impressions: number; clicks: number; spend: number; conversions: number };

    const impressions = Number(metrics.impressions) || 0;
    const clicks = Number(metrics.clicks) || 0;
    const spend = Number(metrics.spend) || 0;
    const conversions = Number(metrics.conversions) || 0;
    const ctr = impressions > 0 ? clicks / impressions : 0;

    if (impressions >= 1000 && ctr < 0.005) {
      recommendations.push({
        type: 'underperforming',
        adId: ad.id,
        adName: ad.name,
        campaignId: ad.campaign_id,
        campaignName: ad.campaign_name,
        metricValue: ctr,
        metricLabel: 'CTR',
        suggestion: `CTR bajo (${(ctr * 100).toFixed(2)}%). Considerá pausar o probar una nueva creatividad.`,
      });
    }

    if (spend > 0 && conversions === 0 && impressions >= 500) {
      recommendations.push({
        type: 'underperforming',
        adId: ad.id,
        adName: ad.name,
        campaignId: ad.campaign_id,
        campaignName: ad.campaign_name,
        metricValue: spend,
        metricLabel: 'Gasto sin conversiones',
        suggestion: `Gastado ${spend.toFixed(2)} sin conversiones. Revisá landing page o audiencia.`,
      });
    }

    if (impressions >= 1000 && ctr >= 0.03 && conversions > 0) {
      recommendations.push({
        type: 'top_opportunity',
        adId: ad.id,
        adName: ad.name,
        campaignId: ad.campaign_id,
        campaignName: ad.campaign_name,
        metricValue: ctr,
        metricLabel: 'CTR',
        suggestion: `Alto rendimiento (${(ctr * 100).toFixed(2)}% CTR). Considerá aumentar el presupuesto.`,
      });
    }
  }

  const campaignStats = db.prepare(`
    SELECT
      ad_campaigns.id,
      ad_campaigns.name,
      COALESCE(SUM(ad_metrics.spend), 0) as total_spend,
      COALESCE(SUM(ad_metrics.conversions), 0) as total_conversions
    FROM ad_campaigns
    LEFT JOIN ad_sets ON ad_sets.campaign_id = ad_campaigns.id
    LEFT JOIN ads ON ads.ad_set_id = ad_sets.id
    LEFT JOIN ad_metrics ON ad_metrics.ad_id = ads.id AND ad_metrics.metric_date >= ?
    ${tenantId ? 'WHERE ad_campaigns.tenant_id = ?' : ''}
    GROUP BY ad_campaigns.id
    ORDER BY total_conversions DESC, total_spend DESC
  `).all(sinceStr, ...(tenantId ? [tenantId] : [])) as Array<{ id: number; name: string; total_spend: number; total_conversions: number }>;

  if (campaignStats.length >= 2) {
    const best = campaignStats[0];
    const worst = campaignStats[campaignStats.length - 1];
    if (best.total_conversions > worst.total_conversions && worst.total_spend > 0) {
      recommendations.push({
        type: 'budget_shift',
        adId: 0,
        adName: `${best.name} → ${worst.name}`,
        campaignId: best.id,
        campaignName: best.name,
        suggestion: `La campaña "${best.name}" convierte más. Considerá trasladar presupuesto desde "${worst.name}".`,
      });
    }
  }

  return recommendations.slice(0, limit);
}
