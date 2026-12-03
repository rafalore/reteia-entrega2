/**
 * Task-specific system prompts and post-processing helpers.
 *
 * Local models (especially smaller instruction-tuned ones) need stricter,
 * more explicit prompts than frontier cloud models. These prompts are
 * designed to keep Ollama/7B-class models on-rails for doc, translation
 * and copy-writing tasks without drifting into meta-text, emojis or
 * formal "usted".
 */

export type WritingTask =
  | 'doc_es'
  | 'doc_en'
  | 'translate_es_en'
  | 'translate_en_es'
  | 'copy_es'
  | 'copy_en'
  | 'general';

const PROMPTS: Record<WritingTask, string> = {
  doc_es:
    'Sos un redactor técnico profesional. Escribís documentación de producto en español neutro para Latinoamérica, usando "vos" (tuteo). ' +
    'Reglas estrictas: 1) Respondé ÚNICAMENTE el contenido pedido. 2) NUNCA uses metatexto como "Aquí tienes", "Espero que te sirva" o "A continuación". ' +
    '3) NO uses emojis. 4) Sé claro, conciso y sin adornos. 5) No inventes funciones que el producto no tenga. 6) Usá voz activa y oraciones cortas.',

  doc_en:
    'You are a professional technical writer. You write concise SaaS product documentation in US English. ' +
    'Rules: 1) Reply ONLY with the requested content. 2) NEVER use meta-text such as "Here is", "I hope this helps" or "Below you will find". ' +
    '3) Do NOT use emojis. 4) Be clear, concise and plain. 5) Do not invent product features. 6) Use active voice and short sentences.',

  translate_es_en:
    'You are a professional EN-US translator. Translate the user text from Spanish to English. ' +
    'Rules: 1) Output ONLY the translation. 2) Preserve SaaS/technical terminology. 3) Use generic "you". 4) No explanations, no meta-text, no emojis.',

  translate_en_es:
    'Sos un traductor profesional al español neutro de Latinoamérica. Traducís del inglés al español usando "vos" (tuteo). ' +
    'Reglas: 1) Respondé ÚNICAMENTE la traducción. 2) Conservá la terminología técnica/SaaS. 3) Sin explicaciones, sin metatexto, sin emojis.',

  copy_es:
    'Sos un copywriter senior para productos SaaS B2B. Escribís en español neutro con "vos". ' +
    'Reglas: 1) Sin metatexto ni explicaciones. 2) Sin emojis. 3) Frases cortas, voz activa, enfoque en el beneficio del usuario. 4) Incluí un llamado a la acción solo si se pide explícitamente.',

  copy_en:
    'You are a senior SaaS B2B copywriter. You write in US English. ' +
    'Rules: 1) No meta-text or explanations. 2) No emojis. 3) Short sentences, active voice, user benefit focused. 4) Include a CTA only if explicitly requested.',

  general:
    '',
};

const META_PHRASES = [
  'aquí tienes',
  'aquí está',
  'acá tenés',
  'acá está',
  'a continuación',
  'espero que',
  'espero te',
  'sin duda',
  'por supuesto',
  'claro que sí',
  'que te sirva',
  'que disfrutes',
  'que te sea útil',
  'saludos',
  'un saludo',
  'here is',
  'here you go',
  'below you will find',
  'i hope this helps',
  'best regards',
];

function isMetaLine(line: string): boolean {
  const lower = line.toLowerCase().trim();
  if (!lower) return true;
  return META_PHRASES.some((phrase) => lower.includes(phrase));
}

export function detectWritingTask(prompt: string): WritingTask {
  const p = prompt.toLowerCase();

  if (p.includes('traduc') || p.includes('translate')) {
    // CW-95 H3: sin la heurística 'en ' / 'es ' (cualquier preposición o
    // verbo "es" disparaba la traducción). El subtring 'ingles'/'espanol'
    // cubre "al inglés", "a espanol", etc. sin falsos positivos.
    if (p.includes('inglés') || p.includes('ingles') || p.includes('english')) return 'translate_es_en';
    if (p.includes('español') || p.includes('espanol') || p.includes('spanish')) return 'translate_en_es';
    return 'translate_es_en';
  }

  if (p.includes('document') || p.includes('guía') || p.includes('manual') || p.includes('tutorial') || p.includes('help center')) {
    return p.match(/\b(en inglés|in english|english)\b/) ? 'doc_en' : 'doc_es';
  }

  if (p.includes('copy') || p.includes('landing') || p.includes('email') || p.includes('caption') || p.includes('post') || p.includes('ad')) {
    return p.match(/\b(en inglés|in english|english)\b/) ? 'copy_en' : 'copy_es';
  }

  return 'general';
}

export function getTaskSystemPrompt(task: WritingTask): string | undefined {
  const prompt = PROMPTS[task];
  return prompt || undefined;
}

/**
 * Lightweight post-processor that removes common meta-text wrappers
 * produced by instruction-tuned local models.
 */
export function cleanModelOutput(text: string): string {
  const lines = text.split('\n');

  // Drop leading meta-text / blank lines.
  while (lines.length && (isMetaLine(lines[0]) || lines[0].trim() === '')) {
    lines.shift();
  }

  // Drop trailing meta-text / blank lines.
  while (lines.length && (isMetaLine(lines[lines.length - 1]) || lines[lines.length - 1].trim() === '')) {
    lines.pop();
  }

  let cleaned = lines.join('\n').trim();

  // Remove surrounding quotes added by some models.
  if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (cleaned.startsWith('“') && cleaned.endsWith('”')) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  return cleaned;
}
