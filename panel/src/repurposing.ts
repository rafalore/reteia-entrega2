/**
 * Módulo de repurposing de contenido (Phase 2).
 * Toma una fuente de contenido (texto, URL, PDF, video, imagen o borrador de blog)
 * y genera borradores adaptados para distintas redes sociales.
 */
import { generateContent, buildSystemPrompt, analyzeImageForEditing } from './llm';
import { fetchUrlText } from './scraper';
import { db, getVideoProject } from './db';
import { getPromptByName } from './db';
import { logger } from './logger';

export const SUPPORTED_NETWORKS = [
  'linkedin_personal',
  'twitter',
  'facebook_page',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'google_business',
  'youtube',
  'threads',
  'mastodon',
] as const;

export type SupportedNetwork = (typeof SUPPORTED_NETWORKS)[number];

export type RepurposeInput =
  | { type: 'text'; text: string }
  | { type: 'url'; url: string }
  | { type: 'pdf'; pdfText?: string }
  | { type: 'video'; videoProjectId: number }
  | { type: 'image'; imagePath: string }
  | { type: 'blog_draft'; blogDraftId: number };

export type RepurposeFormat =
  | 'linkedin_post'
  | 'x_thread'
  | 'instagram_caption'
  | 'facebook_post'
  | 'bluesky_post'
  | 'youtube_description'
  | 'threads_post'
  | 'mastodon_post';

export type RepurposeTone = 'professional' | 'casual' | 'witty' | 'inspiring' | 'promotional' | 'neutral';
export type RepurposeLength = 'short' | 'medium' | 'long';

export const REPURPOSE_FORMATS: { value: RepurposeFormat; label: string }[] = [
  { value: 'linkedin_post', label: 'LinkedIn post' },
  { value: 'x_thread', label: 'X thread' },
  { value: 'instagram_caption', label: 'Instagram caption' },
  { value: 'facebook_post', label: 'Facebook post' },
  { value: 'bluesky_post', label: 'Bluesky post' },
  { value: 'youtube_description', label: 'YouTube description' },
  { value: 'threads_post', label: 'Threads post' },
  { value: 'mastodon_post', label: 'Mastodon post' },
];

export const REPURPOSE_TONES: { value: RepurposeTone; label: string }[] = [
  { value: 'professional', label: 'Profesional' },
  { value: 'casual', label: 'Casual' },
  { value: 'witty', label: 'Ingenioso / witty' },
  { value: 'inspiring', label: 'Inspirador' },
  { value: 'promotional', label: 'Promocional' },
  { value: 'neutral', label: 'Neutro' },
];

export const REPURPOSE_LENGTHS: { value: RepurposeLength; label: string }[] = [
  { value: 'short', label: 'Corto' },
  { value: 'medium', label: 'Medio' },
  { value: 'long', label: 'Largo' },
];

export interface RepurposeOptions {
  networks?: SupportedNetwork[];
  format?: RepurposeFormat;
  tone?: RepurposeTone;
  length?: RepurposeLength;
  llmConfigId?: number;
  extraContext?: string;
  /** Sampling temperature (0-2). undefined = default del modelo/config. */
  temperature?: number;
}

export interface RepurposedPost {
  network: string;
  angle: string;
  title: string;
  content: string;
}

const DEFAULT_REPURPOSER_PROMPT = `Sos el Repurposer Agent. Tomás contenido fuente (artículo, video, imagen, PDF, URL) y generás borradores adaptados para múltiples redes sociales, cada uno con un ángulo distinto.

Antes de escribir cada borrador, razoná internamente (sin escribir ese razonamiento en la respuesta):
1. Análisis de audiencia y objetivo: quién consume este contenido en esa red y qué acción querés que realice.
2. Elección del hook: la primera frase o ángulo que detendrá el scroll.
3. CTA adaptado: el llamado a la acción específico para esa red.

Reglas generales:
- Español neutro, profesional, sin metatexto ("Aquí tienes...", "Espero que te sirva", etc.).
- Cada red debe tener un ángulo y formato distinto; no repitas el mismo hook en todos los borradores.
- Incluí sugerencia de imagen/video si aplica.
- Respetá los constraints de longitud y caracteres por red indicados en el prompt del usuario.

Constraints por red (cuando apliquen):
- LinkedIn: párrafos cortos, 3-5 hashtags, CTA suave, 150-300 palabras.
- X / Twitter: máximo 280 caracteres por tweet; si es hilo, 3-5 tweets numerados; primer tweet con gancho fuerte.
- Instagram: líneas cortas, emojis moderados, 10-15 hashtags al final, tono visual.
- Facebook: conversacional, cercano, emojis opcionales, extensión media.
- Bluesky: similar a X pero permite más extensión, tono conversacional.
- TikTok: script/caption para video corto, frases directas y CTA claro.
- Pinterest: título llamativo + descripción corta.
- Google Business: breve, local, con CTA de contacto/visita.
- YouTube: descripción corta (máximo 200 palabras), 5-10 hashtags relevantes, incluí placeholders de timestamps como [00:00] si aplica.
- Threads: conversacional, hooks cortos de una línea, párrafos de 1-2 oraciones, máximo 1-2 hashtags, CTA en forma de pregunta o invitación.
- Mastodon: similar a X pero sin algoritmo de engagement; usá hashtags moderados (3-5), tono comunidad.

Salida esperada: SOLO un array JSON de objetos con network, angle, title, content. Sin secciones de razonamiento ni texto antes ni después del JSON.`;

function formatInstruction(format?: RepurposeFormat): string {
  switch (format) {
    case 'linkedin_post':
      return 'Formato: LinkedIn post. Usá párrafos cortos, 3-5 hashtags y un CTA suave. Extensión media-larga (150-300 palabras).';
    case 'x_thread':
      return 'Formato: X thread. Generá un hilo numerado de 3-5 tweets. Cada tweet máximo 280 caracteres. Primer tweet con gancho fuerte.';
    case 'instagram_caption':
      return 'Formato: Instagram caption. Líneas cortas, emojis moderados, 10-15 hashtags al final. Tonos visuales.';
    case 'facebook_post':
      return 'Formato: Facebook post. Conversacional, cercano, emojis opcionales, extensión media.';
    case 'bluesky_post':
      return 'Formato: Bluesky post. Similar a X pero permite más extensión. Tonos conversacional.';
    case 'youtube_description':
      return 'Formato: YouTube description. Descripción corta (máximo 200 palabras), 5-10 hashtags relevantes, incluí placeholders de timestamps [00:00] si aplica.';
    case 'threads_post':
      return 'Formato: Threads post. Conversacional, hooks cortos de una línea, párrafos de 1-2 oraciones, máximo 1-2 hashtags, CTA como pregunta o invitación.';
    case 'mastodon_post':
      return 'Formato: Mastodon post. Similar a X, tono de comunidad, 3-5 hashtags, sin jerga de growth hacking.';
    default:
      return '';
  }
}

function toneInstruction(tone?: RepurposeTone): string {
  if (!tone || tone === 'neutral') return '';
  const map: Record<RepurposeTone, string> = {
    professional: 'Tono profesional, educado, directo.',
    casual: 'Tono casual y cercano, como hablando con un colega.',
    witty: 'Tono ingenioso, con toque de humor ligero.',
    inspiring: 'Tono inspirador y motivador.',
    promotional: 'Tono promocional, con llamado a la acción claro.',
    neutral: '',
  };
  return `Tono: ${map[tone]}`;
}

function lengthInstruction(length?: RepurposeLength): string {
  switch (length) {
    case 'short':
      return 'Longitud: corta. Máximo 2 párrafos o 280 caracteres si aplica.';
    case 'medium':
      return 'Longitud: media. Entre 150 y 300 palabras.';
    case 'long':
      return 'Longitud: larga. Entre 300 y 500 palabras.';
    default:
      return '';
  }
}

function getNetworkList(options: RepurposeOptions): string {
  const networks = options.networks?.length ? options.networks : SUPPORTED_NETWORKS;
  return networks.join(', ');
}

function parseRepurposedPosts(text: string, options: RepurposeOptions): RepurposedPost[] {
  const trimmed = text.trim();
  const defaultNetwork = options.networks?.[0] ?? 'linkedin_personal';

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Permite respuestas con chain-of-thought: busca el último array JSON válido.
    const matches = Array.from(trimmed.matchAll(/\[[\s\S]*?\]/g));
    parsed = null;
    for (let i = matches.length - 1; i >= 0; i--) {
      try {
        const candidate = matches[i][0];
        const maybe = JSON.parse(candidate);
        if (Array.isArray(maybe)) {
          parsed = maybe;
          break;
        }
      } catch {
        // continuar con el candidato anterior
      }
    }
  }

  if (!Array.isArray(parsed)) {
    return [
      {
        network: defaultNetwork,
        angle: 'Repurposing',
        title: 'Borrador generado',
        content: trimmed,
      },
    ];
  }

  const allowedNetworks = new Set<string>(options.networks ?? SUPPORTED_NETWORKS);

  return parsed
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
    .map((item) => ({
      network: String(item.network ?? defaultNetwork),
      angle: String(item.angle ?? 'Repurposing'),
      title: String(item.title ?? ''),
      content: String(item.content ?? item.body ?? ''),
    }))
    .filter((post) => allowedNetworks.has(post.network));
}

/**
 * Heurística de calidad 0-100 para un borrador generado.
 * Evalúa longitud según formato, presencia de hook/CTA, ausencia de metatexto
 * y cantidad de hashtags adecuada.
 */
export function scoreRepurposedPost(post: RepurposedPost, format?: RepurposeFormat): number {
  const content = post.content || '';
  const title = post.title || '';
  const fullText = `${title} ${content}`.trim();
  const len = content.length;

  let lengthOk = false;
  switch (format) {
    case 'x_thread':
    case 'threads_post':
    case 'bluesky_post':
      lengthOk = len >= 30 && len <= 500;
      break;
    case 'instagram_caption':
      lengthOk = len >= 60 && len <= 2200;
      break;
    case 'youtube_description':
      lengthOk = len >= 80 && len <= 1500;
      break;
    case 'mastodon_post':
      lengthOk = len >= 30 && len <= 500;
      break;
    case 'linkedin_post':
    case 'facebook_post':
    default:
      lengthOk = len >= 60 && len <= 3000;
      break;
  }

  const hookPattern = /^(¿|¡|por qu[eé]|c[oó]mo|qu[eé]|qui[eé]n|cu[aá]ndo|d[oó]nde|cu[aá]l|descubr[íi]|secretos?|claves?|tips?|gu[ií]a|miniatura|nunca|siempre|error|mito|verdad|imprescindible|esencial|urgente|atenci[oó]n|novedad|dato|curiosidad|por fin|deja de|aprende|conoce|explora|por esto)/i;
  const firstSentence = content.split(/[.!?]\s+/)[0] || '';
  const hasHook = hookPattern.test(fullText) || firstSentence.length <= 120;

  const ctaPattern = /(visita|descarg[aá]|registrate|suscribite|coment[aá]|compart[íi]|seguinos|m[aá]s info|link|consult[aá]|contactanos|aprend[eé] m[aá]s|descubre m[aá]s|reserv[aá]|agend[aá]|llamanos|escribinos|descubre|conoce m[aá]s|hac[eé] clic|toc[aá] el|mir[aá]|unite|sumate|enterate)/i;
  const urlPattern = /(https?:\/\/|www\.)\S+/i;
  const hasCta = ctaPattern.test(content) || urlPattern.test(content);

  const metatextPattern = /(aqu[íi] tienes|aqu[íi] est[áa]|espero que|a continuaci[oó]n|sin m[aá]s|como solicitaste|te presento|te comparto|te dejo|generado por|borrador generado|nota:|importante:|disclaimer)/i;
  const noMetatext = !metatextPattern.test(content);

  const hashtags = content.match(/#\w+/g) || [];
  let hashtagCountOk = false;
  switch (format) {
    case 'linkedin_post':
      hashtagCountOk = hashtags.length >= 2 && hashtags.length <= 8;
      break;
    case 'instagram_caption':
      hashtagCountOk = hashtags.length >= 5 && hashtags.length <= 20;
      break;
    case 'x_thread':
    case 'threads_post':
      hashtagCountOk = hashtags.length <= 5;
      break;
    case 'mastodon_post':
      hashtagCountOk = hashtags.length >= 2 && hashtags.length <= 8;
      break;
    case 'youtube_description':
      hashtagCountOk = hashtags.length >= 3 && hashtags.length <= 15;
      break;
    default:
      hashtagCountOk = hashtags.length <= 12;
  }

  let score = 20;
  if (lengthOk) score += 25;
  if (hasHook) score += 20;
  if (hasCta) score += 15;
  if (noMetatext) score += 15;
  if (hashtagCountOk) score += 20;

  return Math.min(100, Math.max(0, score));
}

/**
 * Filtra borradores que no cumplen el mínimo de calidad (score < 40),
 * que tienen contenido vacío o cuya red no está soportada.
 */
export function validateRepurposedPosts(posts: RepurposedPost[], format?: RepurposeFormat): RepurposedPost[] {
  const allowedNetworks = new Set<string>(SUPPORTED_NETWORKS);
  return posts.filter((post) => {
    if (!post.content || post.content.trim().length < 10) return false;
    if (!allowedNetworks.has(post.network)) return false;
    return scoreRepurposedPost(post, format) >= 40;
  });
}

async function generateRepurposedPosts(
  sourceLabel: string,
  sourceContent: string,
  options: RepurposeOptions
): Promise<RepurposedPost[]> {
  const repurposerPrompt = getPromptByName('repurposer')?.content || DEFAULT_REPURPOSER_PROMPT;
  const system = buildSystemPrompt(repurposerPrompt);

  const formatInstr = formatInstruction(options.format);
  const toneInstr = toneInstruction(options.tone);
  const lengthInstr = lengthInstruction(options.length);
  const networkList = getNetworkList(options);
  const targetInstruction = options.format
    ? `Formato objetivo: ${options.format}. Generá borradores para las redes que correspondan a este formato.`
    : `Redes objetivo: ${networkList}`;

  const prompt = `Contenido fuente (${sourceLabel}):
${sourceContent.slice(0, 8000)}

${targetInstruction}
${formatInstr}
${toneInstr}
${lengthInstr}

Generá un array JSON de borradores con los campos: network, angle, title, content.
Respetá el formato JSON y no agregues texto fuera del array.${options.extraContext ? `\n\nContexto adicional: ${options.extraContext}` : ''}`;

  const result = await generateContent({ prompt, system, configId: options.llmConfigId, temperature: options.temperature });

  if (!result.success) {
    logger.error('[repurposing] generateContent failed:', result.error);
    return [];
  }

  return parseRepurposedPosts(result.text, options);
}

export async function repurposeTextToPosts(
  text: string,
  options: RepurposeOptions
): Promise<RepurposedPost[]> {
  return generateRepurposedPosts('texto libre', text, options);
}

export async function repurposeUrlToPosts(
  url: string,
  options: RepurposeOptions,
  fetcher: typeof fetchUrlText = fetchUrlText
): Promise<RepurposedPost[]> {
  const scraped = await fetcher(url);
  if (scraped.error || !scraped.text) {
    logger.warn('[repurposing] fetchUrlText error:', scraped.error);
    return [
      {
        network: options.networks?.[0] ?? 'linkedin_personal',
        angle: 'Error al leer URL',
        title: 'No se pudo obtener el contenido',
        content: scraped.error || 'La URL no devolvió contenido usable.',
      },
    ];
  }

  const sourceLabel = scraped.title ? `URL: ${scraped.title}` : 'URL';
  return generateRepurposedPosts(sourceLabel, scraped.text, options);
}

export async function repurposePdfToPosts(
  pdfText: string | undefined,
  options: RepurposeOptions
): Promise<RepurposedPost[]> {
  if (!pdfText || pdfText.trim().length === 0) {
    return [
      {
        network: options.networks?.[0] ?? 'linkedin_personal',
        angle: 'Esperando contenido',
        title: 'Pegá el texto del PDF',
        content: 'No se proporcionó texto extraído del PDF. Pegá el contenido para generar los borradores.',
      },
    ];
  }

  return generateRepurposedPosts('PDF', pdfText, options);
}

export async function repurposeVideoToClips(
  videoProjectId: number,
  options: RepurposeOptions
): Promise<RepurposedPost[]> {
  const project = getVideoProject(videoProjectId);
  if (!project) {
    return [
      {
        network: options.networks?.[0] ?? 'linkedin_personal',
        angle: 'Proyecto no encontrado',
        title: 'Video inexistente',
        content: `No se encontró el video project con id ${videoProjectId}.`,
      },
    ];
  }

  let textOverlays: string[] = [];
  try {
    const parsed = JSON.parse(project.text_overlays);
    if (Array.isArray(parsed)) {
      textOverlays = parsed.map((overlay: any) =>
        typeof overlay === 'string' ? overlay : String(overlay.text ?? '')
      );
    }
  } catch {
    textOverlays = [];
  }

  const description = [
    `Proyecto: ${project.name}`,
    `Estado: ${project.status}`,
    textOverlays.length ? `Textos superpuestos: ${textOverlays.join(' | ')}` : '',
    project.output_path ? `Archivo final: ${project.output_path}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return generateRepurposedPosts('video', description, options);
}

export async function repurposeImageToPosts(
  imagePath: string,
  options: RepurposeOptions
): Promise<RepurposedPost[]> {
  const analysis = await analyzeImageForEditing(
    imagePath,
    'Describí esta imagen para generar borradores de redes sociales. Incluí el mensaje principal, estilo, colores dominantes y cualquier texto visible.'
  );

  if (!analysis.success || !analysis.text) {
    logger.warn('[repurposing] analyzeImageForEditing error:', analysis.error);
    return [
      {
        network: options.networks?.[0] ?? 'linkedin_personal',
        angle: 'Error al analizar imagen',
        title: 'No se pudo describir la imagen',
        content: analysis.error || 'No se pudo analizar la imagen.',
      },
    ];
  }

  return generateRepurposedPosts('imagen', analysis.text, options);
}

export async function repurposeBlogToSocial(
  blogDraftId: number,
  options: RepurposeOptions
): Promise<RepurposedPost[]> {
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(blogDraftId) as
    | { title: string; content: string }
    | undefined;

  if (!draft) {
    return [
      {
        network: options.networks?.[0] ?? 'linkedin_personal',
        angle: 'Borrador no encontrado',
        title: 'Borrador inexistente',
        content: `No se encontró el borrador de blog con id ${blogDraftId}.`,
      },
    ];
  }

  const sourceContent = `${draft.title}\n\n${draft.content}`;
  return generateRepurposedPosts('borrador de blog', sourceContent, options);
}

export async function repurposeContent(
  input: RepurposeInput,
  options: RepurposeOptions = {}
): Promise<RepurposedPost[]> {
  switch (input.type) {
    case 'text':
      return repurposeTextToPosts(input.text, options);
    case 'url':
      return repurposeUrlToPosts(input.url, options);
    case 'pdf':
      return repurposePdfToPosts(input.pdfText, options);
    case 'video':
      return repurposeVideoToClips(input.videoProjectId, options);
    case 'image':
      return repurposeImageToPosts(input.imagePath, options);
    case 'blog_draft':
      return repurposeBlogToSocial(input.blogDraftId, options);
    default:
      logger.error('[repurposing] Tipo de entrada no soportado:', (input as any).type);
      return [];
  }
}
