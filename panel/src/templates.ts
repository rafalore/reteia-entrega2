import { db } from './db';

export interface ContentTemplate {
  id: number;
  name: string;
  network: string;
  industry: string;
  objective: string;
  tone: string;
  prompt_template: string;
  variables_json: string;
  is_default: number;
  created_by: number | null;
  usage_count: number;
  created_at: string;
  updated_at: string;
}

export interface ContentTemplateInput {
  name?: string;
  network: string;
  industry: string;
  objective: string;
  tone: string;
  prompt_template: string;
  variables_json?: string;
  is_default?: number;
  created_by?: number;
}

export interface TemplateFilters {
  network?: string;
  industry?: string;
  objective?: string;
  q?: string;
}

export function createTemplate(input: ContentTemplateInput): ContentTemplate {
  const name = input.name || `${input.network} · ${input.industry} · ${input.objective}`;
  const variablesJson = input.variables_json ?? '{}';
  const result = db
    .prepare(
      `INSERT INTO content_templates
       (name, network, industry, objective, tone, prompt_template, variables_json, is_default, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      name,
      input.network,
      input.industry,
      input.objective,
      input.tone,
      input.prompt_template,
      variablesJson,
      input.is_default ?? 0,
      input.created_by ?? null,
    );
  return getTemplateById(Number(result.lastInsertRowid))!;
}

export function updateTemplate(id: number, input: Partial<ContentTemplateInput>): ContentTemplate | undefined {
  const existing = getTemplateById(id);
  if (!existing) return undefined;
  db.prepare(
    `UPDATE content_templates SET
      name = COALESCE(?, name),
      network = COALESCE(?, network),
      industry = COALESCE(?, industry),
      objective = COALESCE(?, objective),
      tone = COALESCE(?, tone),
      prompt_template = COALESCE(?, prompt_template),
      variables_json = COALESCE(?, variables_json),
      is_default = COALESCE(?, is_default),
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(
    input.name ?? null,
    input.network ?? null,
    input.industry ?? null,
    input.objective ?? null,
    input.tone ?? null,
    input.prompt_template ?? null,
    input.variables_json ?? null,
    input.is_default ?? null,
    id,
  );
  return getTemplateById(id);
}

export function deleteTemplate(id: number): boolean {
  const result = db.prepare('DELETE FROM content_templates WHERE id = ?').run(id);
  return result.changes > 0;
}

export function getTemplateById(id: number): ContentTemplate | undefined {
  const row = db.prepare('SELECT * FROM content_templates WHERE id = ?').get(id);
  return (row as ContentTemplate | null) ?? undefined;
}

export function listTemplates(filters: TemplateFilters = {}, limit = 200, offset = 0): ContentTemplate[] {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (filters.network && filters.network !== 'all') {
    conditions.push('network = ?');
    params.push(filters.network);
  }
  if (filters.industry && filters.industry !== 'all') {
    conditions.push('industry = ?');
    params.push(filters.industry);
  }
  if (filters.objective && filters.objective !== 'all') {
    conditions.push('objective = ?');
    params.push(filters.objective);
  }
  if (filters.q) {
    conditions.push('(name LIKE ? OR prompt_template LIKE ?)');
    params.push(`%${filters.q}%`, `%${filters.q}%`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(limit, offset);
  return db
    .prepare(`SELECT * FROM content_templates ${where} ORDER BY usage_count DESC, name ASC LIMIT ? OFFSET ?`)
    .all(...params) as ContentTemplate[];
}

export function countTemplates(filters: TemplateFilters = {}): number {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (filters.network && filters.network !== 'all') {
    conditions.push('network = ?');
    params.push(filters.network);
  }
  if (filters.industry && filters.industry !== 'all') {
    conditions.push('industry = ?');
    params.push(filters.industry);
  }
  if (filters.objective && filters.objective !== 'all') {
    conditions.push('objective = ?');
    params.push(filters.objective);
  }
  if (filters.q) {
    conditions.push('(name LIKE ? OR prompt_template LIKE ?)');
    params.push(`%${filters.q}%`, `%${filters.q}%`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const row = db.prepare(`SELECT COUNT(*) as c FROM content_templates ${where}`).get(...params) as { c: number } | undefined;
  return Number(row?.c || 0);
}

export function incrementTemplateUsage(id: number): boolean {
  const result = db
    .prepare('UPDATE content_templates SET usage_count = usage_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(id);
  return result.changes > 0;
}

export function cloneTemplate(id: number, createdBy?: number): ContentTemplate | undefined {
  const source = getTemplateById(id);
  if (!source) return undefined;
  return createTemplate({
    name: `${source.name} (copia)`,
    network: source.network,
    industry: source.industry,
    objective: source.objective,
    tone: source.tone,
    prompt_template: source.prompt_template,
    variables_json: source.variables_json,
    is_default: 0,
    created_by: createdBy ?? source.created_by ?? undefined,
  });
}

export function parseTemplateVariables(template: ContentTemplate): Record<string, string> {
  try {
    const parsed = JSON.parse(template.variables_json || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>;
  } catch {
    // ignore
  }
  return {};
}

export function renderTemplatePrompt(template: ContentTemplate, variables: Record<string, string>): string {
  let prompt = template.prompt_template;
  const vars = { ...parseTemplateVariables(template), ...variables };
  for (const [key, value] of Object.entries(vars)) {
    prompt = prompt.replace(new RegExp(`\\{\\s*${key}\\s*\\}`, 'g'), String(value ?? ''));
  }
  return prompt;
}

export function getTemplateNetworks(): string[] {
  const rows = db.prepare("SELECT DISTINCT network FROM content_templates WHERE network <> '' ORDER BY network").all() as { network: string }[];
  return rows.map((r) => r.network);
}

export function getTemplateIndustries(): string[] {
  const rows = db.prepare("SELECT DISTINCT industry FROM content_templates WHERE industry <> '' ORDER BY industry").all() as { industry: string }[];
  return rows.map((r) => r.industry);
}

export function getTemplateObjectives(): string[] {
  const rows = db.prepare("SELECT DISTINCT objective FROM content_templates WHERE objective <> '' ORDER BY objective").all() as { objective: string }[];
  return rows.map((r) => r.objective);
}

export function seedDefaultTemplates(createdBy?: number): number {
  const existing = db.prepare('SELECT COUNT(*) as c FROM content_templates').get() as { c: number };
  if (existing.c > 0) return 0;

  const networks = ['LinkedIn', 'X', 'Facebook', 'Instagram', 'blog', 'email'];
  const industries = ['Tecnología', 'Servicios', 'Retail', 'Salud', 'Educación', 'Industrial', 'General'];
  const objectives = ['engagement', 'lead gen', 'awareness', 'recruitment'];
  const tones = ['profesional', 'amigable', 'persuasivo', 'técnico', 'inspirador'];

  const templates: Omit<ContentTemplateInput, 'is_default'>[] = [
    { network: 'LinkedIn', industry: 'Tecnología', objective: 'awareness', tone: 'profesional', prompt_template: 'Escribí un post de LinkedIn para {brand} sobre {topic}. Destacá el impacto de la tecnología en {audience} y cerrá con una pregunta de reflexión. Usá un tono {tone}.', variables_json: '{"brand":"","topic":"","audience":"","tone":"profesional"}' },
    { network: 'LinkedIn', industry: 'Servicios', objective: 'lead gen', tone: 'profesional', prompt_template: 'Publicación de LinkedIn para {brand}: explicá en 3 puntos cómo tu servicio de {service} resuelve {pain_point} para {audience}. Incluí un CTA suave para agendar una llamada.', variables_json: '{"brand":"","service":"","pain_point":"","audience":""}' },
    { network: 'LinkedIn', industry: 'Industrial', objective: 'recruitment', tone: 'inspirador', prompt_template: 'Post de LinkedIn de {brand} buscando talento para el puesto de {role}. Describí la cultura, los desafíos técnicos y cómo aplicar. Tono {tone}.', variables_json: '{"brand":"","role":"","tone":"inspirador"}' },
    { network: 'LinkedIn', industry: 'Educación', objective: 'engagement', tone: 'amigable', prompt_template: 'Contenido de LinkedIn para {brand}: compartí un dato útil sobre {topic} y pedí a la comunidad que comparta su experiencia. Tono {tone}.', variables_json: '{"brand":"","topic":"","tone":"amigable"}' },
    { network: 'LinkedIn', industry: 'Salud', objective: 'awareness', tone: 'profesional', prompt_template: 'Post de LinkedIn para {brand} sobre {topic} en el sector salud. Enfatizá la importancia de {benefit} para {audience}.', variables_json: '{"brand":"","topic":"","benefit":"","audience":""}' },
    { network: 'LinkedIn', industry: 'Retail', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Publicación de LinkedIn para {brand}: anunciá una solución para {audience} que mejora {metric}. Incluí un CTA para conocer más.', variables_json: '{"brand":"","audience":"","metric":""}' },
    { network: 'LinkedIn', industry: 'General', objective: 'engagement', tone: 'profesional', prompt_template: 'Post de LinkedIn para {brand} con una lista de 5 lecciones aprendidas sobre {topic}. Pedí comentarios al final.', variables_json: '{"brand":"","topic":""}' },
    { network: 'LinkedIn', industry: 'Tecnología', objective: 'lead gen', tone: 'técnico', prompt_template: 'Post técnico de LinkedIn para {brand} explicando cómo {product} funciona bajo el capó. Dirigido a {audience}.', variables_json: '{"brand":"","product":"","audience":""}' },
    { network: 'X', industry: 'Tecnología', objective: 'awareness', tone: 'profesional', prompt_template: 'Tweet de {brand} sobre {topic} en máximo 280 caracteres. Incluí 2 hashtags relevantes.', variables_json: '{"brand":"","topic":""}' },
    { network: 'X', industry: 'Servicios', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Tweet de {brand} destacando el beneficio {benefit} de {service}. CTA para visitar la web.', variables_json: '{"brand":"","benefit":"","service":""}' },
    { network: 'X', industry: 'Retail', objective: 'engagement', tone: 'amigable', prompt_template: 'Tweet de {brand} sobre {topic} con tono {tone}. Preguntá a la audiencia por su opinión.', variables_json: '{"brand":"","topic":"","tone":"amigable"}' },
    { network: 'X', industry: 'Educación', objective: 'awareness', tone: 'inspirador', prompt_template: 'Tweet de {brand} con una cita o dato inspirador sobre {topic}. Máximo 280 caracteres.', variables_json: '{"brand":"","topic":""}' },
    { network: 'X', industry: 'Industrial', objective: 'recruitment', tone: 'profesional', prompt_template: 'Tweet de {brand} anunciando búsqueda de {role}. Incluí link o instrucciones para aplicar.', variables_json: '{"brand":"","role":""}' },
    { network: 'X', industry: 'Salud', objective: 'engagement', tone: 'amigable', prompt_template: 'Tweet de {brand} con un tip rápido sobre {topic} para {audience}. Máximo 280 caracteres.', variables_json: '{"brand":"","topic":"","audience":""}' },
    { network: 'X', industry: 'General', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Tweet de {brand} promocionando {offer}. Urgencia suave y CTA claro.', variables_json: '{"brand":"","offer":""}' },
    { network: 'X', industry: 'Tecnología', objective: 'engagement', tone: 'técnico', prompt_template: 'Hilo de 3 tweets de {brand} explicando {topic} para {audience}. Numerado.', variables_json: '{"brand":"","topic":"","audience":""}' },
    { network: 'Facebook', industry: 'Retail', objective: 'engagement', tone: 'amigable', prompt_template: 'Post de Facebook para {brand} sobre {topic}. Incluí una pregunta y emojis moderados.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Facebook', industry: 'Servicios', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Post de Facebook de {brand} presentando {service}. Beneficios claros y CTA para contactar.', variables_json: '{"brand":"","service":""}' },
    { network: 'Facebook', industry: 'Educación', objective: 'awareness', tone: 'inspirador', prompt_template: 'Post de Facebook para {brand} sobre la importancia de {topic}. Historia corta y mensaje positivo.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Facebook', industry: 'Salud', objective: 'engagement', tone: 'amigable', prompt_template: 'Post de Facebook de {brand} con un mitos y verdades sobre {topic}. Pedí interacción.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Facebook', industry: 'Industrial', objective: 'recruitment', tone: 'profesional', prompt_template: 'Post de Facebook de {brand} buscando {role}. Describí beneficios y link de postulación.', variables_json: '{"brand":"","role":""}' },
    { network: 'Facebook', industry: 'Tecnología', objective: 'awareness', tone: 'profesional', prompt_template: 'Post de Facebook para {brand} anunciando {product}. Características principales y beneficio para {audience}.', variables_json: '{"brand":"","product":"","audience":""}' },
    { network: 'Facebook', industry: 'General', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Post de Facebook de {brand} con una oferta de {offer}. CTA para aprovechar.', variables_json: '{"brand":"","offer":""}' },
    { network: 'Facebook', industry: 'Retail', objective: 'awareness', tone: 'amigable', prompt_template: 'Post de Facebook de {brand} mostrando uso de {product} en situación real. Tono cercano.', variables_json: '{"brand":"","product":""}' },
    { network: 'Instagram', industry: 'Retail', objective: 'engagement', tone: 'amigable', prompt_template: 'Caption de Instagram para {brand} sobre {topic}. Emojis, hashtags y pregunta final.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Instagram', industry: 'Tecnología', objective: 'awareness', tone: 'profesional', prompt_template: 'Caption de Instagram de {brand} presentando {product}. Frase de gancho y CTA en bio.', variables_json: '{"brand":"","product":""}' },
    { network: 'Instagram', industry: 'Servicios', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Caption de Instagram de {brand} para promocionar {service}. Testimonio corto y link.', variables_json: '{"brand":"","service":""}' },
    { network: 'Instagram', industry: 'Educación', objective: 'awareness', tone: 'inspirador', prompt_template: 'Caption de Instagram de {brand} con un micro-tip sobre {topic}. Tono motivador.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Instagram', industry: 'Salud', objective: 'engagement', tone: 'amigable', prompt_template: 'Caption de Instagram de {brand} sobre hábito saludable relacionado con {topic}. Pregunta final.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Instagram', industry: 'Industrial', objective: 'recruitment', tone: 'profesional', prompt_template: 'Caption de Instagram de {brand} buscando {role}. Usá hashtags de empleo.', variables_json: '{"brand":"","role":""}' },
    { network: 'Instagram', industry: 'General', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Caption de Instagram de {brand} con oferta {offer}. Urgencia y CTA.', variables_json: '{"brand":"","offer":""}' },
    { network: 'Instagram', industry: 'Retail', objective: 'awareness', tone: 'amigable', prompt_template: 'Caption de Instagram de {brand} contando historia detrás de {product}. Tono cercano.', variables_json: '{"brand":"","product":""}' },
    { network: 'blog', industry: 'Tecnología', objective: 'awareness', tone: 'profesional', prompt_template: 'Artículo de blog para {brand} titulado "{title}". Introducción, 3 secciones y conclusión. Tono {tone}.', variables_json: '{"brand":"","title":"","tone":"profesional"}' },
    { network: 'blog', industry: 'Servicios', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Artículo de blog para {brand}: "{title}". Explicá el problema, la solución de {service} y un CTA al final.', variables_json: '{"brand":"","title":"","service":""}' },
    { network: 'blog', industry: 'Educación', objective: 'engagement', tone: 'amigable', prompt_template: 'Artículo de blog para {brand}: "{title}". Guía paso a paso con ejemplos prácticos.', variables_json: '{"brand":"","title":""}' },
    { network: 'blog', industry: 'Retail', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Artículo de blog para {brand} comparando opciones de {topic} y recomendando {product}.', variables_json: '{"brand":"","topic":"","product":""}' },
    { network: 'blog', industry: 'Salud', objective: 'awareness', tone: 'profesional', prompt_template: 'Artículo de blog para {brand} sobre {topic}. Basado en evidencia, con consejos aplicables.', variables_json: '{"brand":"","topic":""}' },
    { network: 'blog', industry: 'Industrial', objective: 'awareness', tone: 'técnico', prompt_template: 'Artículo técnico de blog para {brand} sobre {topic}. Dirigido a ingenieros de {audience}.', variables_json: '{"brand":"","topic":"","audience":""}' },
    { network: 'blog', industry: 'General', objective: 'engagement', tone: 'inspirador', prompt_template: 'Artículo de blog para {brand}: "{title}". Historia de transformación y lecciones aprendidas.', variables_json: '{"brand":"","title":""}' },
    { network: 'blog', industry: 'Tecnología', objective: 'lead gen', tone: 'profesional', prompt_template: 'Artículo de blog para {brand} con un caso de uso de {product} en {industry}. Incluí resultados medibles.', variables_json: '{"brand":"","product":"","industry":""}' },
    { network: 'email', industry: 'Tecnología', objective: 'lead gen', tone: 'profesional', prompt_template: 'Email de {brand} para {audience} sobre {topic}. Asunto llamativo, cuerpo breve y CTA claro.', variables_json: '{"brand":"","audience":"","topic":""}' },
    { network: 'email', industry: 'Servicios', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Email de {brand} promocionando {service}. Beneficio principal, prueba social y botón de acción.', variables_json: '{"brand":"","service":""}' },
    { network: 'email', industry: 'Retail', objective: 'engagement', tone: 'amigable', prompt_template: 'Email de {brand} con novedades de {topic}. Tono cercano y link a la tienda.', variables_json: '{"brand":"","topic":""}' },
    { network: 'email', industry: 'Educación', objective: 'awareness', tone: 'inspirador', prompt_template: 'Email de {brand} invitando a {event}. Valor, fecha y CTA para registrarse.', variables_json: '{"brand":"","event":""}' },
    { network: 'email', industry: 'Salud', objective: 'engagement', tone: 'profesional', prompt_template: 'Email de {brand} con consejos de {topic} para {audience}. Link para agendar turno.', variables_json: '{"brand":"","topic":"","audience":""}' },
    { network: 'email', industry: 'Industrial', objective: 'recruitment', tone: 'profesional', prompt_template: 'Email de {brand} para candidatos al puesto {role}. Descripción y pasos para aplicar.', variables_json: '{"brand":"","role":""}' },
    { network: 'email', industry: 'General', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Email de {brand} con oferta {offer}. Urgencia y CTA.', variables_json: '{"brand":"","offer":""}' },
    { network: 'email', industry: 'Tecnología', objective: 'awareness', tone: 'técnico', prompt_template: 'Email técnico de {brand} sobre {topic}. Explicá conceptos clave para {audience}.', variables_json: '{"brand":"","topic":"","audience":""}' },
    { network: 'LinkedIn', industry: 'General', objective: 'recruitment', tone: 'profesional', prompt_template: 'Post de LinkedIn de {brand} presentando la cultura y buscando {role}. Incluí link de postulación.', variables_json: '{"brand":"","role":""}' },
    { network: 'X', industry: 'General', objective: 'awareness', tone: 'amigable', prompt_template: 'Tweet de {brand} compartiendo un behind the scenes de {topic}. Tono humano.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Facebook', industry: 'Tecnología', objective: 'engagement', tone: 'técnico', prompt_template: 'Post de Facebook de {brand} explicando {topic} con una analogía sencilla para {audience}.', variables_json: '{"brand":"","topic":"","audience":""}' },
    { network: 'Instagram', industry: 'Tecnología', objective: 'lead gen', tone: 'profesional', prompt_template: 'Caption de Instagram de {brand} con un carrusel sobre {topic}. Slide a slide en bullets.', variables_json: '{"brand":"","topic":""}' },
    { network: 'blog', industry: 'Servicios', objective: 'awareness', tone: 'profesional', prompt_template: 'Artículo de blog para {brand}: "{title}". Preguntas frecuentes respondidas.', variables_json: '{"brand":"","title":""}' },
    { network: 'email', industry: 'Servicios', objective: 'awareness', tone: 'profesional', prompt_template: 'Email de bienvenida de {brand} para nuevos suscriptores. Presentá {service} y próximos pasos.', variables_json: '{"brand":"","service":""}' },
    { network: 'LinkedIn', industry: 'Tecnología', objective: 'engagement', tone: 'técnico', prompt_template: 'Post de LinkedIn de {brand} con una infografía textual sobre {topic}. Datos clave en bullets.', variables_json: '{"brand":"","topic":""}' },
    { network: 'X', industry: 'Retail', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Tweet de {brand} anunciando descuento en {offer}. CTA y link.', variables_json: '{"brand":"","offer":""}' },
    { network: 'Facebook', industry: 'Educación', objective: 'engagement', tone: 'amigable', prompt_template: 'Post de Facebook de {brand} con una encuesta sobre {topic}. Pregunta clara y opciones.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Instagram', industry: 'Salud', objective: 'awareness', tone: 'inspirador', prompt_template: 'Caption de Instagram de {brand} con un reto de {topic} de 7 días. CTA para compartir progreso.', variables_json: '{"brand":"","topic":""}' },
    { network: 'blog', industry: 'Industrial', objective: 'lead gen', tone: 'profesional', prompt_template: 'Artículo de blog para {brand}: "{title}". Cómo {service} reduce costos en {industry}.', variables_json: '{"brand":"","title":"","service":"","industry":""}' },
    { network: 'email', industry: 'Retail', objective: 'awareness', tone: 'amigable', prompt_template: 'Email de {brand} presentando nuevo {product}. Storytelling y link al catálogo.', variables_json: '{"brand":"","product":""}' },
    { network: 'LinkedIn', industry: 'Retail', objective: 'engagement', tone: 'amigable', prompt_template: 'Post de LinkedIn de {brand} sobre tendencias de {topic} en retail. Pregunta final.', variables_json: '{"brand":"","topic":""}' },
    { network: 'X', industry: 'Educación', objective: 'recruitment', tone: 'profesional', prompt_template: 'Tweet de {brand} buscando {role}. Destacá formación y crecimiento.', variables_json: '{"brand":"","role":""}' },
    { network: 'Facebook', industry: 'Industrial', objective: 'awareness', tone: 'técnico', prompt_template: 'Post de Facebook de {brand} mostrando proceso de {topic}. Video sugerido en texto.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Instagram', industry: 'General', objective: 'engagement', tone: 'amigable', prompt_template: 'Caption de Instagram de {brand} con un día típico del equipo. Tono humano y cercano.', variables_json: '{"brand":""}' },
    { network: 'blog', industry: 'Salud', objective: 'engagement', tone: 'amigable', prompt_template: 'Artículo de blog para {brand}: "{title}". Preguntas y respuestas prácticas.', variables_json: '{"brand":"","title":""}' },
    { network: 'email', industry: 'Industrial', objective: 'lead gen', tone: 'profesional', prompt_template: 'Email de {brand} para {audience} sobre {topic}. Propuesta de valor y reunión técnica.', variables_json: '{"brand":"","audience":"","topic":""}' },
    { network: 'LinkedIn', industry: 'Educación', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Post de LinkedIn de {brand} promocionando {course}. Beneficios, duración y CTA.', variables_json: '{"brand":"","course":""}' },
    { network: 'X', industry: 'Salud', objective: 'awareness', tone: 'profesional', prompt_template: 'Tweet de {brand} con un dato de salud sobre {topic}. Fuente o descargo.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Facebook', industry: 'Salud', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Post de Facebook de {brand} promocionando {service}. Testimonio y CTA.', variables_json: '{"brand":"","service":""}' },
    { network: 'Instagram', industry: 'Retail', objective: 'lead gen', tone: 'persuasivo', prompt_template: 'Caption de Instagram de {brand} con antes/después de {topic}. CTA para comprar.', variables_json: '{"brand":"","topic":""}' },
    { network: 'blog', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'Artículo de blog para {brand}: "{title}". Visión del mercado y recomendaciones.', variables_json: '{"brand":"","title":""}' },
    { network: 'email', industry: 'Educación', objective: 'engagement', tone: 'amigable', prompt_template: 'Email de {brand} con recursos gratuitos sobre {topic}. Link a contenido.', variables_json: '{"brand":"","topic":""}' },
    { network: 'LinkedIn', industry: 'Industrial', objective: 'awareness', tone: 'técnico', prompt_template: 'Post de LinkedIn de {brand} explicando estándar o norma {topic}. Dirigido a {audience}.', variables_json: '{"brand":"","topic":"","audience":""}' },
    { network: 'X', industry: 'Industrial', objective: 'engagement', tone: 'profesional', prompt_template: 'Tweet de {brand} con un dato de producción sobre {topic}. Máximo 280 caracteres.', variables_json: '{"brand":"","topic":""}' },
    { network: 'Facebook', industry: 'General', objective: 'engagement', tone: 'amigable', prompt_template: 'Post de Facebook de {brand} agradeciendo a la comunidad. Tono cercano.', variables_json: '{"brand":""}' },
    { network: 'Instagram', industry: 'Educación', objective: 'awareness', tone: 'inspirador', prompt_template: 'Caption de Instagram de {brand} sobre {topic}. CTA para guardar el post.', variables_json: '{"brand":"","topic":""}' },
    { network: 'blog', industry: 'Tecnología', objective: 'engagement', tone: 'amigable', prompt_template: 'Artículo de blog para {brand}: "{title}". Tutorial rápido con ejemplos de código si aplica.', variables_json: '{"brand":"","title":""}' },
    { network: 'email', industry: 'General', objective: 'awareness', tone: 'profesional', prompt_template: 'Email mensual de {brand} con novedades y contenido destacado. Tono {tone}.', variables_json: '{"brand":"","tone":"profesional"}' },
  ];

  const insert = db.prepare(
    `INSERT INTO content_templates
     (name, network, industry, objective, tone, prompt_template, variables_json, is_default, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  let inserted = 0;
  for (let i = 0; i < templates.length; i++) {
    const t = templates[i];
    const name = `${t.network} · ${t.objective} · ${t.industry} ${i + 1}`;
    insert.run(
      name,
      t.network,
      t.industry,
      t.objective,
      t.tone,
      t.prompt_template,
      t.variables_json ?? '{}',
      1,
      createdBy ?? null,
    );
    inserted++;
  }
  return inserted;
}
