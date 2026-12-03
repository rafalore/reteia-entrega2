import { SignJWT } from 'jose';
import { db, getAppSetting } from './db';
import { decryptSecret } from './crypto';
import { logger } from './logger';

export interface SeoDraftLike {
  id?: number;
  title: string;
  content: string;
  content_html?: string | null;
  keywords?: string;
  target?: string;
  hero_image?: string | null;
  hero_alt?: string | null;
}

export interface SeoAnalysisOptions {
  keyword?: string;
  channel?: string;
  siteUrl?: string;
}

export interface SeoAnalysisResult {
  score: number;
  readabilityScore: number;
  recommendations: string[];
  keywordSuggestions: { keyword: string; volume?: number; score?: number; source: string }[];
  gscData: { query: string; clicks: number; impressions: number; ctr: number; position: number }[];
  titleLength: number;
  metaLength: number;
  h1Count: number;
  h2Count: number;
  h3Count: number;
  keywordDensity: number;
  internalLinks: number;
  externalLinks: number;
  wordCount: number;
  message?: string;
}

export interface SavedSeoAnalysis {
  id: number;
  draft_id: number;
  keyword: string | null;
  score: number;
  readability_score: number | null;
  recommendations_json: string | null;
  gsc_data_json: string | null;
  created_at: string;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaDescription(html: string): string {
  const match = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i)
    || html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']description["'][^>]*>/i);
  return match ? match[1] : '';
}

function countHeadings(html: string): { h1: number; h2: number; h3: number } {
  return {
    h1: (html.match(/<h1[\s>]/gi) || []).length,
    h2: (html.match(/<h2[\s>]/gi) || []).length,
    h3: (html.match(/<h3[\s>]/gi) || []).length,
  };
}

function countLinks(html: string): { internal: number; external: number } {
  const links = html.match(/<a[^>]+href=["']([^"']+)["'][^>]*>/gi) || [];
  let internal = 0;
  let external = 0;
  for (const link of links) {
    const hrefMatch = link.match(/href=["']([^"']+)["']/i);
    const href = hrefMatch ? hrefMatch[1] : '';
    if (href.startsWith('http://') || href.startsWith('https://')) {
      external++;
    } else if (href.startsWith('/') || href.startsWith('#')) {
      internal++;
    }
  }
  return { internal, external };
}

function countSyllablesEs(word: string): number {
  // Simple Spanish syllable estimator based on vowel groups.
  const vowels = 'aeiouáéíóúü';
  let count = 0;
  let prevVowel = false;
  for (const ch of word.toLowerCase()) {
    const isVowel = vowels.includes(ch);
    if (isVowel && !prevVowel) count++;
    prevVowel = isVowel;
  }
  return Math.max(1, count);
}

function fleschKincaidSpanish(text: string): number {
  const sentences = text.split(/[.!?;:]+/).filter(s => s.trim().length > 0);
  const words = text.trim().split(/\s+/).filter(w => w.length > 0);
  if (!sentences.length || !words.length) return 0;
  const syllables = words.reduce((sum, w) => sum + countSyllablesEs(w), 0);
  const avgSentenceLength = words.length / sentences.length;
  const avgSyllablesPerWord = syllables / words.length;
  // Adapted Flesch Reading Ease for Spanish; higher is easier.
  const ease = 206.84 - 1.02 * avgSentenceLength - 0.6 * avgSyllablesPerWord * 10;
  return Math.max(0, Math.min(100, ease));
}

function keywordDensity(text: string, keyword: string): number {
  if (!keyword.trim()) return 0;
  const words = text.toLowerCase().split(/\W+/).filter(w => w.length > 0);
  if (!words.length) return 0;
  const normalized = keyword.toLowerCase().trim();
  const matches = words.filter(w => w === normalized || w.includes(normalized)).length;
  return (matches / words.length) * 100;
}

export function analyzeSEO(draft: SeoDraftLike, options: SeoAnalysisOptions = {}): SeoAnalysisResult {
  const html = draft.content_html || draft.content || '';
  const plain = stripHtml(html);
  const title = draft.title || '';
  const meta = extractMetaDescription(html);
  const headings = countHeadings(html);
  const links = countLinks(html);
  const wordCount = plain.split(/\s+/).filter(w => w.length > 0).length;
  const keyword = options.keyword || (draft.keywords ? draft.keywords.split(',')[0].trim() : '');
  const density = keywordDensity(plain, keyword);
  const readability = fleschKincaidSpanish(plain);

  let score = 100;
  const recommendations: string[] = [];

  // Title length ideal 50-60
  if (title.length < 30) {
    score -= 15;
    recommendations.push('El título es muy corto. Ideal: 50-60 caracteres.');
  } else if (title.length < 50) {
    score -= 5;
    recommendations.push('El título está por debajo de 50 caracteres; amplialo hasta 50-60.');
  } else if (title.length > 60) {
    score -= 10;
    recommendations.push('El título supera los 60 caracteres; acortalo para que no se trunque en Google.');
  }

  // Meta description ideal 150-160
  if (meta.length === 0) {
    score -= 15;
    recommendations.push('Agregá una meta description de 150-160 caracteres.');
  } else if (meta.length < 120) {
    score -= 5;
    recommendations.push('La meta description es corta; extendela a 150-160 caracteres.');
  } else if (meta.length > 160) {
    score -= 5;
    recommendations.push('La meta description supera los 160 caracteres; acortala.');
  }

  // Heading structure
  if (headings.h1 === 0) {
    score -= 10;
    recommendations.push('Incluí exactamente un H1 con la keyword principal.');
  } else if (headings.h1 > 1) {
    score -= 5;
    recommendations.push('Usá un solo H1 por página.');
  }
  if (headings.h2 > 6) {
    score -= 5;
    recommendations.push('Reducí la cantidad de H2 para mejorar la jerarquía.');
  }
  if (headings.h3 > 10) {
    score -= 3;
    recommendations.push('Hay muchos H3; verificá que no fragmenten demasiado la lectura.');
  }

  // Keyword usage
  if (keyword) {
    if (!title.toLowerCase().includes(keyword.toLowerCase())) {
      score -= 10;
      recommendations.push('Incluí la keyword principal en el título.');
    }
    if (!meta.toLowerCase().includes(keyword.toLowerCase())) {
      score -= 5;
      recommendations.push('Incluí la keyword principal en la meta description.');
    }
    if (density < 1) {
      score -= 8;
      recommendations.push('La densidad de keyword es baja (menos del 1%). Usala naturalmente en el texto.');
    } else if (density > 3) {
      score -= 8;
      recommendations.push('La densidad de keyword supera el 3%; reducila para evitar keyword stuffing.');
    }
  } else {
    score -= 5;
    recommendations.push('Definí una keyword principal para el análisis.');
  }

  // Links
  if (links.internal === 0) {
    score -= 5;
    recommendations.push('Agregá al menos un enlace interno.');
  }
  if (links.external === 0) {
    score -= 3;
    recommendations.push('Considerá agregar enlaces externos de referencia cuando sea relevante.');
  }

  // Readability
  if (readability < 40) {
    score -= 5;
    recommendations.push('El texto es difícil de leer. Acortá oraciones y usá palabras más simples.');
  }

  // Word count
  if (wordCount < 150) {
    score -= 5;
    recommendations.push('El contenido es muy breve. Considerá ampliarlo para posicionar mejor.');
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    readabilityScore: Math.round(readability),
    recommendations,
    keywordSuggestions: [],
    gscData: [],
    titleLength: title.length,
    metaLength: meta.length,
    h1Count: headings.h1,
    h2Count: headings.h2,
    h3Count: headings.h3,
    keywordDensity: Math.round(density * 100) / 100,
    internalLinks: links.internal,
    externalLinks: links.external,
    wordCount,
  };
}

export async function enrichKeywordSuggestions(
  result: SeoAnalysisResult,
  options: SeoAnalysisOptions
): Promise<SeoAnalysisResult> {
  const gsc = await fetchGscQueries(options);
  if (gsc.length) {
    result.gscData = gsc;
    result.keywordSuggestions = [
      ...result.keywordSuggestions,
      ...gsc.map(q => ({ keyword: q.query, score: q.clicks, source: 'gsc' })),
    ];
  } else {
    result.message = (result.message ? result.message + ' ' : '') + 'Google Search Console no está configurado o no devolvió datos.';
  }

  const dataforseo = await fetchDataForSeoSuggestions(options);
  if (dataforseo.length) {
    result.keywordSuggestions = [...result.keywordSuggestions, ...dataforseo];
  }

  const trends = await fetchGoogleTrendsSuggestions(options);
  if (trends.length) {
    result.keywordSuggestions = [...result.keywordSuggestions, ...trends];
  }

  return result;
}

async function fetchGscQueries(options: SeoAnalysisOptions): Promise<SeoAnalysisResult['gscData']> {
  const encryptedJson = getAppSetting('gsc_service_account_json');
  if (!encryptedJson) return [];

  const json = decryptSecret(encryptedJson);
  if (!json) return [];

  let credentials: any;
  try {
    credentials = JSON.parse(json);
  } catch {
    logger.warn('[seo] gsc_service_account_json no es JSON válido');
    return [];
  }

  const siteUrl = options.siteUrl || credentials.site_url || getAppSetting('gsc_site_url');
  if (!siteUrl) return [];

  try {
    const privateKey = credentials.private_key;
    const clientEmail = credentials.client_email;
    if (!privateKey || !clientEmail) return [];

    const jwt = await new SignJWT({ scope: 'https://www.googleapis.com/auth/webmasters.readonly' })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(clientEmail)
      .setAudience('https://oauth2.googleapis.com/token')
      .setExpirationTime('1h')
      .setIssuedAt()
      .sign(privateKey);

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    });
    if (!tokenRes.ok) {
      logger.warn('[seo] GSC token error:', await tokenRes.text());
      return [];
    }
    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;

    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const queryRes = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        startDate,
        endDate,
        dimensions: ['query'],
        rowLimit: 20,
      }),
    });
    if (!queryRes.ok) {
      logger.warn('[seo] GSC query error:', await queryRes.text());
      return [];
    }
    const data = await queryRes.json();
    const rows = Array.isArray(data.rows) ? data.rows : [];
    return rows
      .sort((a: any, b: any) => (b.clicks || 0) - (a.clicks || 0))
      .map((r: any) => ({
        query: r.keys?.[0] || '',
        clicks: r.clicks || 0,
        impressions: r.impressions || 0,
        ctr: r.ctr || 0,
        position: r.position || 0,
      }))
      .filter((r: any) => r.query);
  } catch (err: any) {
    logger.warn('[seo] Error consultando GSC:', err.message);
    return [];
  }
}

async function fetchDataForSeoSuggestions(options: SeoAnalysisOptions): Promise<{ keyword: string; volume?: number; score?: number; source: string }[]> {
  const login = getAppSetting('dataforseo_login');
  const encryptedPassword = getAppSetting('dataforseo_password');
  if (!login || !encryptedPassword) return [];

  const password = decryptSecret(encryptedPassword);
  if (!password) return [];

  const keyword = options.keyword;
  if (!keyword) return [];

  try {
    const res = await fetch('https://api.dataforseo.com/v3/keywords_data/google_ads/keywords_for_keywords/live', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(`${login}:${password}`).toString('base64'),
      },
      body: JSON.stringify([{
        keywords: [keyword],
        location_code: 2826,
        language_code: 'es',
        depth: 20,
      }]),
    });
    if (!res.ok) {
      logger.warn('[seo] DataForSEO error:', await res.text());
      return [];
    }
    const data = await res.json();
    const tasks = Array.isArray(data.tasks) ? data.tasks : [];
    const items: any[] = [];
    for (const task of tasks) {
      const result = task.result?.[0];
      if (result?.items) {
        items.push(...result.items);
      }
    }
    return items.slice(0, 10).map((item: any) => ({
      keyword: String(item.keyword || ''),
      volume: item.search_volume || undefined,
      score: item.competition_index || undefined,
      source: 'dataforseo',
    })).filter(i => i.keyword);
  } catch (err: any) {
    logger.warn('[seo] Error consultando DataForSEO:', err.message);
    return [];
  }
}

async function fetchGoogleTrendsSuggestions(options: SeoAnalysisOptions): Promise<{ keyword: string; volume?: number; score?: number; source: string }[]> {
  const apiKey = getAppSetting('google_trends_api_key');
  if (!apiKey) return [];
  // Google Trends no expone una API oficial pública sin autenticación de OAuth2 avanzada.
  // Se deja el hook para futura integración; por ahora retorna vacío.
  return [];
}

export function saveSeoAnalysis(
  draftId: number,
  keyword: string,
  result: SeoAnalysisResult
): SavedSeoAnalysis {
  const insert = db.prepare(`
    INSERT INTO seo_analyses (draft_id, keyword, score, readability_score, recommendations_json, gsc_data_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const run = insert.run(
    draftId,
    keyword || null,
    result.score,
    result.readabilityScore,
    JSON.stringify(result.recommendations),
    JSON.stringify(result.gscData)
  );
  return getSeoAnalysisById(Number(run.lastInsertRowid))!;
}

function getSeoAnalysisById(id: number): SavedSeoAnalysis | undefined {
  return db.prepare('SELECT * FROM seo_analyses WHERE id = ?').get(id) as SavedSeoAnalysis | undefined;
}

export function getLatestSeoAnalysis(draftId: number): SavedSeoAnalysis | undefined {
  return db.prepare('SELECT * FROM seo_analyses WHERE draft_id = ? ORDER BY created_at DESC LIMIT 1').get(draftId) as SavedSeoAnalysis | undefined;
}

export function listSeoAnalysesByDraft(draftId: number): SavedSeoAnalysis[] {
  return db.prepare('SELECT * FROM seo_analyses WHERE draft_id = ? ORDER BY created_at DESC').all(draftId) as SavedSeoAnalysis[];
}

/**
 * BlogSeoScore - Lightweight on-page SEO scoring for published blog posts.
 */
export interface BlogSeoScore {
  score: number;
  recommendations: string[];
  checks: { id: string; label: string; ok: boolean; detail: string }[];
  metrics: {
    titleLength: number;
    metaLength: number;
    h1Count: number;
    wordCount: number;
    hasCanonical: boolean;
    hasOgImage: boolean;
    noIndex: boolean;
  };
}

/**
 * BlogSeoInput - Shape of a blog post (or edited form values) for scoring.
 */
export interface BlogSeoInput {
  title: string;
  seoTitle?: string | null;
  description?: string | null;
  content?: string;
  canonicalUrl?: string | null;
  ogImage?: string | null;
  noIndex?: boolean;
}

function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * scoreBlogSeo - Score the on-page SEO of a blog post.
 *
 * Evaluates SERP title length (50-60), meta description length (150-160),
 * single H1, word count, canonical URL, OG image and noIndex. A keyword
 * argument adds title/keyword coverage checks.
 *
 * @param post - Post data (already persisted or edited form values).
 * @param options - Optional keyword for coverage checks.
 * @returns Score, per-check breakdown and recommendations.
 */
export function scoreBlogSeo(post: BlogSeoInput, options: { keyword?: string } = {}): BlogSeoScore {
  const serpTitle = post.seoTitle || post.title || '';
  const meta = post.description || '';
  const plain = stripMarkdown(post.content || '');
  const h1Count = (post.content || '').match(/^#\s+/gm)?.length || 0;
  const wordCount = plain.split(/\s+/).filter(w => w.length > 0).length;
  const hasCanonical = !!post.canonicalUrl;
  const hasOgImage = !!post.ogImage;
  const noIndex = !!post.noIndex;
  const keyword = (options.keyword || '').trim().toLowerCase();

  let score = 100;
  const recommendations: string[] = [];
  const checks: BlogSeoScore['checks'] = [];
  const check = (id: string, label: string, ok: boolean, detail: string, penalty: number, tip?: string) => {
    checks.push({ id, label, ok, detail });
    if (!ok) {
      score -= penalty;
      if (tip) recommendations.push(tip);
    }
  };

  const titleOk = serpTitle.length >= 50 && serpTitle.length <= 60;
  check('title', 'Título SERP (50-60 caracteres)', titleOk, `${serpTitle.length} caracteres`, serpTitle.length === 0 ? 20 : 10,
    serpTitle.length === 0
      ? 'Definí un título SEO para el post.'
      : serpTitle.length < 50
        ? `El título SEO tiene ${serpTitle.length} caracteres; amplialo a 50-60.`
        : `El título SEO tiene ${serpTitle.length} caracteres; acortalo a 50-60 para que no se trunque en Google.`);

  const metaOk = meta.length >= 150 && meta.length <= 160;
  check('meta', 'Meta description (150-160 caracteres)', metaOk, `${meta.length} caracteres`,
    meta.length === 0 ? 20 : meta.length > 180 ? 15 : 10,
    meta.length === 0
      ? 'Agregá una meta description de 150-160 caracteres.'
      : meta.length < 150
        ? `La meta description tiene ${meta.length} caracteres; extendela a 150-160.`
        : meta.length > 180
          ? `La meta description tiene ${meta.length} caracteres; supera el máximo de 180 del sitio. Acortala a 150-160.`
          : `La meta description tiene ${meta.length} caracteres; ajustala al rango 150-160.`);

  check('h1', 'Un solo H1 en el contenido', h1Count === 1, `${h1Count} H1`, h1Count === 0 ? 10 : 5,
    h1Count === 0 ? 'Incluí un H1 con la keyword principal.' : 'Usá un solo H1 por post.');

  check('words', 'Contenido suficiente (>= 300 palabras)', wordCount >= 300, `${wordCount} palabras`, 5,
    'El contenido es breve; ampliarlo mejora el posicionamiento.');

  check('canonical', 'URL canónica definida', hasCanonical, hasCanonical ? String(post.canonicalUrl) : 'Sin definir', 5,
    'Definí la URL canónica para consolidar señal SEO y evitar contenido duplicado.');

  check('og', 'Imagen Open Graph definida', hasOgImage, hasOgImage ? 'Definida' : 'Sin definir', 3,
    'Definí una imagen OG; mejora el CTR al compartir en redes.');

  if (keyword) {
    const inTitle = serpTitle.toLowerCase().includes(keyword);
    check('keyword', 'Keyword en el título', inTitle, inTitle ? 'Presente' : 'Ausente', 10,
      `Incluí la keyword "${keyword}" en el título SEO.`);
    const inMeta = meta.toLowerCase().includes(keyword);
    check('keywordMeta', 'Keyword en la meta description', inMeta, inMeta ? 'Presente' : 'Ausente', 5,
      `Incluí la keyword "${keyword}" en la meta description.`);
  }

  if (noIndex) {
    score -= 30;
    recommendations.push('El post tiene noIndex activado: Google no lo indexará. Desactivalo si querés posicionarlo.');
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    recommendations,
    checks,
    metrics: {
      titleLength: serpTitle.length,
      metaLength: meta.length,
      h1Count,
      wordCount,
      hasCanonical,
      hasOgImage,
      noIndex,
    },
  };
}
