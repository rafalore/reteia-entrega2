/**
 * @file quality-guardrails.ts
 * @brief Quality guardrails for AI-generated content across all social networks.
 *
 * @description
 * This module implements optional, UI-configurable quality rules that are
 * injected into system prompts and applied to generated text. The goal is to
 * reduce generic, low-value AI output ("AI slop") on every social platform,
 * because LinkedIn, Instagram/Meta, YouTube and TikTok are all tightening
 * policies against low-quality, mass-produced or inauthentic content.
 *
 * Key platform realities (2026):
 *   - LinkedIn: the only platform that has confirmed reach suppression for
 *     generic AI-generated posts. Its LLM-based feed ranks by "depth score"
 *     (sustained attention, saves, quality comments), not likes.
 *   - Instagram/Meta: no confirmed AI-origin reach penalty, but demotes
 *     unoriginal/reposted content and spammy behavior. Originality matters.
 *   - YouTube: monetization and Partner Program eligibility penalize
 *     mass-produced, templated AI content; realistic synthetic media must be
 *     disclosed.
 *   - TikTok: mandates labeling of realistic AI-generated/edited content;
 *     labels do not reduce reach, but undisclosed synthetic media is a policy
 *     violation.
 *
 * The options are stored per-prompt in the `quality_options` JSON column of
 * the `prompts` table. They can be enabled/disabled from the prompt editor UI.
 *
 * Responsibilities:
 *   - Define selectable quality options with labels, help text and prompt fragments.
 *   - Build a unified quality-instructions block from active options.
 *   - Provide a lightweight heuristic scanner that flags generic AI phrases.
 *
 * Related files:
 *   - `db.ts`: prompt storage and `quality_options` persistence.
 *   - `llm.ts`: consumes `buildQualityPrompt` when assembling system prompts.
 *   - `views.ts`: renders the option checkboxes in the prompt form.
 */

/**
 * @summary Supported quality guardrail option keys.
 */
export type PromptQualityOption =
  | 'avoid_generic_phrases'
  | 'require_story_or_data'
  | 'require_takeaway'
  | 'human_voice_first'
  | 'ban_meta_text'
  | 'no_engagement_bait'
  | 'platform_specific_adaptation'
  | 'disclosure_when_ai_realistic'
  | 'original_visuals'
  | 'avoid_cross_posting_identical';

/**
 * @summary Shape of the persisted quality options object.
 */
export type PromptQualityOptions = Partial<Record<PromptQualityOption, boolean>>;

/**
 * @summary Human-readable metadata for each quality option.
 */
export interface QualityOptionDefinition {
  key: PromptQualityOption;
  label: string;
  description: string;
  promptText: string;
}

/**
 * @summary All available quality options, ordered as they appear in the UI.
 */
export const QUALITY_OPTION_DEFINITIONS: QualityOptionDefinition[] = [
  {
    key: 'avoid_generic_phrases',
    label: 'Evitar frases genéricas de IA',
    description:
      'Prohíbe expresiones vacías como "en el mundo actual", "transformación digital", "verdadero valor reside en", "data driven", "sinergia", etc. Aplica a LinkedIn, X, Instagram, Facebook, blog.',
    promptText: `
Regla de calidad - EVITAR FRASES GENÉRICAS DE IA:
- NO uses frases hechas, abstractas o que suenen a contenido de IA genérica.
- Ejemplos prohibidos en cualquier red: "en el mundo actual", "en el contexto actual", "en la era de la IA", "en la era digital", "la transformación digital", "el verdadero valor reside en", "la clave está en", "los grandes líderes", "impulsar la innovación", "potenciar el ecosistema", "fomentar la innovación", "sinergia", "paradigma", "holístico", "escalable", "leverage", "data driven", "customer centric", "omnicanal", "end to end", "best in class", "world class", "industry leading", "cutting edge", "state of the art", "valor agregado", "solutivo", "pensamiento disruptivo", "game changer".
- Si detectás que caíste en una de esas frases, reescribila con una idea concreta, específica y original de la empresa o del tema.`
  },
  {
    key: 'require_story_or_data',
    label: 'Exigir historia, caso o dato concreto',
    description:
      'Obliga a incluir al menos una anécdota real, caso de cliente, lección aprendida o dato numérico. Crítico para LinkedIn (depth score), X e Instagram.',
    promptText: `
Regla de calidad - HISTORIA O DATO CONCRETO:
- El contenido DEBE incluir al menos una de estas cosas: una anécdota real de la empresa/marca, un caso de cliente concreto (sin nombre si no se puede), una lección aprendida vivida, o un dato numérico verificable.
- No alcanza con dar opiniones generales. La idea abstracta debe estar anclada a un ejemplo real.
- Si no tenés un ejemplo propio, usá un dato del sector pero citado o contextualizado; nunca inventes casos de clientes.
- En LinkedIn esto es especialmente importante: el algoritmo premia "profundidad" (tiempo de lectura, saves, comentarios de calidad), no likes rápidos.`
  },
  {
    key: 'require_takeaway',
    label: 'Exigir aprendizaje práctico',
    description:
      'Cada pieza debe dejar al lector una acción, criterio o aprendizaje aplicable.',
    promptText: `
Regla de calidad - APRENDIZAJE PRÁCTICO:
- Al final del contenido, el lector debe poder responder: "¿qué me llevo para mi trabajo?".
- Incluí un takeaway concreto: una acción, un criterio de decisión, una pregunta para reflexionar o un paso siguiente.
- El takeaway debe ser específico al tema, no genérico.`
  },
  {
    key: 'human_voice_first',
    label: 'Priorizar voz humana y auténtica',
    description:
      'El texto debe sonar escrito por una persona real, no por un comité o un modelo de IA.',
    promptText: `
Regla de calidad - VOZ HUMANA:
- Escribí como una persona real, no como un consultor genérico o un manual corporativo.
- Usá oraciones cortas, preguntas ocasionales, conectores naturales y un punto de vista propio.
- Está bien mostrar incertidumbre o ironía leve cuando sea honesto.
- NO escribas listas de buzzwords ni párrafos perfectamente simétricos.
- En X/Twitter permití un tono más conversacional; en LinkedIn mantené credibilidad profesional pero sin parecer un comunicado de prensa.`
  },
  {
    key: 'ban_meta_text',
    label: 'Prohibir metatexto',
    description:
      'Elimina "aquí tienes", "espero que te sirva", "a continuación" y similares.',
    promptText: `
Regla de calidad - SIN METATEXTO:
- NO uses frases como "aquí tienes", "acá tenés", "a continuación", "espero que te sirva", "sin duda", "por supuesto", "en resumen", "en conclusión" al inicio o final como relleno.
- Respondé directamente con el contenido pedido.`
  },
  {
    key: 'no_engagement_bait',
    label: 'Evitar engagement bait',
    description:
      'Prohíbe "comentá SI", "doble tap si estás de acuerdo", "compartí si...", "etiquetá a un amigo". Penalizado en LinkedIn, Instagram y Facebook.',
    promptText: `
Regla de calidad - SIN ENGAGEMENT BAIT:
- NO uses frases tipo "comentá SI", "doble tap si estás de acuerdo", "compartí si...", "etiquetá a un amigo", "dejá un emoji", "respondé con una palabra".
- El llamado a la acción debe ser natural y relacionado con el contenido (ej. "¿Vos qué harías en este caso?" o "Contanos tu experiencia").
- LinkedIn, Instagram y Facebook penalizan explícitamente el engagement bait.`
  },
  {
    key: 'platform_specific_adaptation',
    label: 'Adaptar por red social',
    description:
      'Reforzar las reglas de formato y tono de cada red: LinkedIn, X, Instagram, TikTok, Facebook, YouTube, Pinterest, blog.',
    promptText: `
Regla de calidad - ADAPTACIÓN POR RED SOCIAL:
- LinkedIn: profesional, con insight específico, 150-250 palabras, 3-5 hashtags relevantes, sin engagement bait. Priorizá "depth score": contenido que invite a leer hasta el final, guardar y comentar con ideas propias.
- X/Twitter: conciso, gancho inicial fuerte, máximo 280 caracteres (o thread si es necesario), hashtags mínimos.
- Instagram: caption visual, emojis con moderación, líneas cortas, hashtags enfocados, CTA suave.
- TikTok: script/caption para video corto, frases directas, CTA claro. Si el video usa IA realista, recordá que TikTok exige etiquetado.
- Facebook Page: conversacional, ligeramente más largo, cercano.
- YouTube: títulos descriptivos, descripción útil. Si el contenido es sintético realista debe declararse. Evitá templates genéricos masivos.
- Pinterest: título llamativo + descripción útil + link.
- Blog: artículo SEO con título, subtítulos, extensión media-larga y datos concretos.`
  },
  {
    key: 'disclosure_when_ai_realistic',
    label: 'Recordar etiquetado de contenido AI realista',
    description:
      'YouTube y TikTok exigen disclosure cuando el contenido sintético podría confundirse con realidad.',
    promptText: `
Regla de calidad - TRANSPARENCIA CON CONTENIDO AI REALISTA:
- Si el contenido incluye imágenes, video o audio generados por IA que puedan parecer reales (personas, lugares, eventos, voces), el equipo de publicación debe etiquetarlo adecuadamente.
- YouTube: declarar en la descripción cuando el contenido sea sintético realista.
- TikTok: usar la etiqueta "AI-generated content" cuando corresponda.
- LinkedIn/Instagram/Facebook: no requieren disclosure por texto asistido por IA, pero sí evitar presentar imágenes sintéticas como fotografías reales.`
  },
  {
    key: 'original_visuals',
    label: 'Evitar imágenes stock/genéricas',
    description:
      'Prioriza imágenes, carruseles o videos originales sobre visuales de stock. Especialmente importante en Instagram, Pinterest y LinkedIn.',
    promptText: `
Regla de calidad - VISUALES ORIGINALES:
- Cuando el post vaya acompañado de imagen o video, priorizá material propio o específico de la empresa/escenario real.
- Evitá imágenes de stock con personas sonrientes genéricas, gestos exagerados o escenarios irreales.
- En Instagram, Pinterest y LinkedIn, los carruseles y documentos con contenido propio suelen tener mejor rendimiento que imágenes genéricas.`
  },
  {
    key: 'avoid_cross_posting_identical',
    label: 'Evitar publicar idéntico en todas las redes',
    description:
      'No publiques exactamente el mismo texto en todas las plataformas. Cada red necesita adaptación.',
    promptText: `
Regla de calidad - NO CROSS-POSTING IDÉNTICO:
- NUNCA publiques exactamente el mismo texto en LinkedIn, X, Instagram, Facebook, etc.
- Adaptá el ángulo, la longitud, el tono y los hashtags a cada red.
- Las plataformas detectan contenido repetido/templateado y lo asocian con baja calidad o spam.`
  },
];

/**
 * @summary Default quality options object (all disabled).
 */
export function defaultQualityOptions(): PromptQualityOptions {
  const defaults: PromptQualityOptions = {};
  for (const def of QUALITY_OPTION_DEFINITIONS) {
    defaults[def.key] = false;
  }
  return defaults;
}

/**
 * @summary Merge persisted options over defaults so unknown keys are ignored.
 */
export function normalizeQualityOptions(raw?: string | PromptQualityOptions | null): PromptQualityOptions {
  const defaults = defaultQualityOptions();
  if (!raw) return defaults;
  let parsed: PromptQualityOptions = {};
  try {
    parsed = typeof raw === 'string' ? (JSON.parse(raw) as PromptQualityOptions) : raw;
  } catch {
    return defaults;
  }
  // Only keep known keys.
  const result: PromptQualityOptions = {};
  for (const def of QUALITY_OPTION_DEFINITIONS) {
    result[def.key] = typeof parsed[def.key] === 'boolean' ? parsed[def.key] : defaults[def.key];
  }
  return result;
}

/**
 * @summary Build the instruction block appended to a system prompt.
 * @param options - Active quality options.
 * @returns A string with the selected quality rules, or empty if none active.
 */
export function buildQualityPrompt(options: PromptQualityOptions): string {
  const active = QUALITY_OPTION_DEFINITIONS.filter((def) => options[def.key]);
  if (active.length === 0) return '';

  const fragments = active.map((def) => def.promptText.trim());
  return `\n\n--- GUARDRAILS DE CALIDAD (activados por el administrador) ---\n\n${fragments.join('\n\n')}`;
}

/**
 * @summary Generic AI-sounding phrases used by the heuristic scanner.
 * These are intentionally broad; the scanner flags, it does not block.
 */
export const GENERIC_AI_PHRASES = [
  'en el mundo actual',
  'en el contexto actual',
  'en la era de la IA',
  'en la era digital',
  'la transformación digital',
  'el verdadero valor reside en',
  'la clave está en',
  'los grandes líderes',
  'impulsar la innovación',
  'potenciar el ecosistema',
  'fomentar la innovación',
  'sinergia',
  'paradigma',
  'holístico',
  'escalable',
  'leverage',
  'adaptive',
  'agile',
  'disruptivo',
  'game changer',
  'pensamiento disruptivo',
  'valor agregado',
  'solutivo',
  'alineado con',
  'objetivos estratégicos',
  'excelencia operativa',
  'customer centric',
  'data driven',
  'omnicanal',
  'end to end',
  'best in class',
  'world class',
  'industry leading',
  'cutting edge',
  'state of the art',
  'a continuación',
  'aquí tienes',
  'acá tenés',
  'espero que te sirva',
  'sin duda',
  'por supuesto',
  'comentá si',
  'comenta si',
  'doble tap',
  'etiqueta a un amigo',
  'compartí si',
];

/**
 * @summary Optional provider that returns additional phrases to avoid.
 * @description Defaults to the built-in list so tests and callers that do not
 * configure a database-backed provider keep working without side effects.
 */
let phraseProvider: () => string[] = () => GENERIC_AI_PHRASES;

/**
 * @summary Replace the phrase provider used by detectGenericPhrases.
 * @param provider - Function returning the current list of phrases to avoid.
 */
export function setPhraseProvider(provider: () => string[]) {
  phraseProvider = provider;
}

/**
 * @summary Scan generated text for generic AI-sounding phrases.
 * @param text - Generated content.
 * @returns List of matched phrases found in the text (lowercased).
 */
export function detectGenericPhrases(text: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const found = new Set<string>();
  const phrases = [...GENERIC_AI_PHRASES, ...phraseProvider()];
  for (const phrase of phrases) {
    if (lower.includes(phrase.toLowerCase())) {
      found.add(phrase);
    }
  }
  return Array.from(found);
}

/**
 * @summary Build a human-readable warning from generic-phrase matches.
 */
export function buildGenericPhraseWarning(phrases: string[]): string {
  if (phrases.length === 0) return '';
  const list = phrases.map((p) => `"${p}"`).join(', ');
  return `El texto contiene frases que pueden sonar genéricas o marcadas como IA en LinkedIn, Instagram o Meta: ${list}. Considerá agregar una historia, dato o voz más personal.`;
}
