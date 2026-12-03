/**
 * Módulo de campañas editoriales.
 * Gestiona la planificación, generación progresiva y memoria de posts relacionados.
 */
import { db, type Campaign, type Draft, getDraftsByCampaign, incrementCampaignPostsCreated } from './db';
import { getPromptByName } from './db';
import { generateContent, buildMasterSystemPrompt } from './llm';
import { remember, recall } from './memory';
import { getBrand } from './brand';

const DEFAULT_ANGLES = [
  { order: 1, title: 'Problema', description: 'Plantear el dolor o desafío principal del público objetivo.' },
  { order: 2, title: 'Solución', description: 'Presentar el enfoque o solución de la empresa.' },
  { order: 3, title: 'Caso práctico', description: 'Mostrar un ejemplo real o aplicación práctica.' },
  { order: 4, title: 'Datos / tendencia', description: 'Apoyar con datos, benchmarks o tendencias del sector.' },
  { order: 5, title: 'Llamado a la acción', description: 'Cerrar con un CTA claro y medible.' },
];

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key) => vars[key] ?? '');
}

export interface CampaignPlanItem {
  order: number;
  title: string;
  description: string;
  objective?: string;
}

export interface CampaignPlan {
  items: CampaignPlanItem[];
}

export async function buildCampaignPlan(
  campaign: Campaign,
  existingPosts: Draft[] = [],
  llmConfigId?: number
): Promise<{ success: boolean; plan?: CampaignPlan; error?: string }> {
  const promptTemplate = getPromptByName('campaign_planner');
  const brand = getBrand();
  const system = buildMasterSystemPrompt();

  const vars: Record<string, string> = {
    company_name: brand.company_name || 'la empresa',
    website_name: brand.website_name || '',
    campaign_name: campaign.name,
    campaign_objective: campaign.objective || '',
    campaign_target_audience: campaign.target_audience || '',
    campaign_keywords: campaign.keywords || '',
    desired_posts: String(campaign.desired_posts || 5),
    existing_posts: existingPosts.length
      ? existingPosts.map((p, i) => `${i + 1}. ${p.title}\n${p.content.slice(0, 300)}`).join('\n\n')
      : 'Ninguno.',
  };

  const prompt = interpolateTemplate(promptTemplate?.content || defaultCampaignPlannerPrompt(), vars);
  const result = await generateContent({ prompt, system, configId: llmConfigId });
  if (!result.success) {
    return { success: false, error: result.error };
  }

  // Parsear lista numerada del plan; si falla, usar estructura por defecto
  const items = parseNumberedPlan(result.text, campaign.desired_posts || 5);
  return { success: true, plan: { items } };
}

function defaultCampaignPlannerPrompt(): string {
  return `Planificá una campaña editorial de {{desired_posts}} posts para {{company_name}}.

Campaña: {{campaign_name}}
Objetivo: {{campaign_objective}}
Público: {{campaign_target_audience}}
Keywords: {{campaign_keywords}}

Posts existentes:
{{existing_posts}}

Devolvé una lista numerada de {{desired_posts}} posts, cada uno con título y una breve descripción del ángulo. Evitá repetir ángulos ya usados.`;
}

function parseNumberedPlan(text: string, desiredPosts: number): CampaignPlanItem[] {
  const lines = text.split('\n').filter(l => l.trim());
  const items: CampaignPlanItem[] = [];
  const seenOrders = new Set<number>();

  for (const line of lines) {
    const match = line.match(/^\s*(\d+)[\.\-\)]\s*(.+)$/);
    if (match) {
      const order = parseInt(match[1], 10);
      if (seenOrders.has(order)) continue;
      seenOrders.add(order);
      const rest = match[2].trim();
      const [title, description] = rest.includes(':') || rest.includes('–') || rest.includes('-')
        ? splitTitleDescription(rest)
        : [rest, ''];
      items.push({ order, title: cleanTitle(title), description: description || `Post ${order} de la campaña.` });
    }
  }

  // Completar con ángulos por defecto si faltan
  for (let i = 1; i <= desiredPosts; i++) {
    if (!seenOrders.has(i)) {
      const fallback = DEFAULT_ANGLES[(i - 1) % DEFAULT_ANGLES.length];
      items.push({ order: i, title: fallback.title, description: fallback.description });
    }
  }

  return items.sort((a, b) => a.order - b.order).slice(0, desiredPosts);
}

function splitTitleDescription(rest: string): [string, string] {
  const separators = [':', '–', '-'];
  for (const sep of separators) {
    const idx = rest.indexOf(sep);
    if (idx > 0) {
      return [rest.slice(0, idx).trim(), rest.slice(idx + 1).trim()];
    }
  }
  return [rest, ''];
}

function cleanTitle(title: string): string {
  return title.replace(/\*\*/g, '').replace(/^#+\s*/, '').trim();
}

export function getCampaignMemory(campaignId: number): Promise<{ success: boolean; results: { id: number; content: string; similarity: number; metadata: Record<string, any> }[]; error?: string }> {
  return recall('continuar campaña editorial', `campaign_${campaignId}`, 10, { forContext: true });
}

export async function generateNextCampaignPost(
  campaign: Campaign,
  order: number,
  llmConfigId?: number
): Promise<{ success: boolean; draftId?: number; error?: string }> {
  const brand = getBrand();
  const system = buildMasterSystemPrompt();
  const promptTemplate = getPromptByName('campaign_post_writer');

  const existingPosts = getDraftsByCampaign(campaign.id);
  const memory = await getCampaignMemory(campaign.id);
  const previousPostsBlock = memory.success && memory.results.length
    ? memory.results.map(r => `Post (${r.metadata.order || '?'}): ${r.content}`).join('\n\n')
    : existingPosts.map(p => `Post #${p.campaign_order}: ${p.title}\n${p.content.slice(0, 500)}`).join('\n\n') || 'Ninguno.';

  const planResult = await buildCampaignPlan(campaign, existingPosts, llmConfigId);
  const angle = planResult.success
    ? planResult.plan!.items.find(i => i.order === order) || DEFAULT_ANGLES[(order - 1) % DEFAULT_ANGLES.length]
    : DEFAULT_ANGLES[(order - 1) % DEFAULT_ANGLES.length];

  const vars: Record<string, string> = {
    company_name: brand.company_name || 'la empresa',
    website_name: brand.website_name || '',
    campaign_name: campaign.name,
    campaign_objective: campaign.objective || '',
    campaign_target_audience: campaign.target_audience || '',
    campaign_keywords: campaign.keywords || '',
    previous_posts: previousPostsBlock,
    post_order: String(order),
    post_angle: `${angle.title}. ${angle.description}`,
  };

  const prompt = interpolateTemplate(promptTemplate?.content || defaultCampaignPostWriterPrompt(), vars);
  const result = await generateContent({ prompt, system, configId: llmConfigId });
  if (!result.success) {
    return { success: false, error: result.error };
  }

  const title = result.text.split('\n')[0].slice(0, 120);
  const insertResult = db.prepare(`
    INSERT INTO drafts (title, content, content_type, category, country, status, campaign_id, campaign_order, network)
    VALUES (?, ?, 'post', 'ia', 'both', 'pending', ?, ?, 'linkedin')
  `).run(`[Campaña] ${title}`, result.text, campaign.id, order);
  const draftId = Number(insertResult.lastInsertRowid);

  // Guardar en memoria de campaña
  await remember(`campaign_${campaign.id}`, result.text, { campaign_id: campaign.id, order, draft_id: draftId });

  // Actualizar contador de posts creados
  incrementCampaignPostsCreated(campaign.id);

  return { success: true, draftId };
}

function defaultCampaignPostWriterPrompt(): string {
  return `Sos el redactor de {{company_name}}. Escribí el post número {{post_order}} de la campaña "{{campaign_name}}".

Ángulo: {{post_angle}}
Objetivo: {{campaign_objective}}
Público: {{campaign_target_audience}}
Keywords: {{campaign_keywords}}

Posts anteriores de la campaña:
{{previous_posts}}

Mantené coherencia con los anteriores, no repitas argumentos y construí una narrativa progresiva. Devolvé únicamente el texto listo para publicar.`;
}

export async function generateCampaignThread(
  campaign: Campaign,
  count: number,
  llmConfigId?: number
): Promise<{ success: boolean; draftIds?: number[]; error?: string }> {
  const draftIds: number[] = [];
  let parentId: number | null = null;

  for (let i = 1; i <= count; i++) {
    const result = await generateThreadPost({
      topic: campaign.name,
      keywords: campaign.keywords || '',
      target: campaign.target_audience || '',
      index: i,
      count,
      llmConfigId,
      campaignId: campaign.id,
      threadParentId: parentId,
    });
    if (!result.success) {
      return { success: false, error: result.error, draftIds };
    }
    draftIds.push(result.draftId!);
    if (parentId === null) {
      parentId = result.draftId!;
    }
  }

  return { success: true, draftIds };
}

interface ThreadPostOptions {
  topic: string;
  keywords: string;
  target: string;
  index: number;
  count: number;
  llmConfigId?: number;
  campaignId?: number;
  threadParentId?: number | null;
}

export async function generateThreadPost(options: ThreadPostOptions): Promise<{ success: boolean; draftId?: number; error?: string }> {
  const brand = getBrand();
  const system = buildMasterSystemPrompt();
  const promptTemplate = getPromptByName('thread_writer');

  const vars: Record<string, string> = {
    company_name: brand.company_name || 'la empresa',
    website_name: brand.website_name || '',
    topic: options.topic,
    thread_count: String(options.count),
    thread_index: String(options.index),
    keywords: options.keywords,
    target: options.target,
  };

  const prompt = interpolateTemplate(promptTemplate?.content || defaultThreadWriterPrompt(), vars);
  const result = await generateContent({ prompt, system, configId: options.llmConfigId });
  if (!result.success) {
    return { success: false, error: result.error };
  }

  const title = result.text.split('\n')[0].slice(0, 120);
  const isFirst = options.index === 1;
  const parentId = isFirst ? null : (options.threadParentId ?? null);

  const insertResult = db.prepare(`
    INSERT INTO drafts (title, content, content_type, category, country, status, is_thread_post, thread_parent_id, thread_order, network, campaign_id)
    VALUES (?, ?, 'post', 'ia', 'both', 'pending', 1, ?, ?, 'linkedin', ?)
  `).run(
    `[Hilo ${options.index}/${options.count}] ${title}`,
    result.text,
    parentId,
    options.index,
    options.campaignId ?? null
  );
  const draftId = Number(insertResult.lastInsertRowid);

  if (options.campaignId) {
    await remember(`campaign_${options.campaignId}`, result.text, { campaign_id: options.campaignId, thread_order: options.index, draft_id: draftId });
    incrementCampaignPostsCreated(options.campaignId);
  }

  return { success: true, draftId };
}

function defaultThreadWriterPrompt(): string {
  return `Sos el creador de hilos de {{company_name}}.

Tema: {{topic}}
Post {{thread_index}} de {{thread_count}}.
Keywords: {{keywords}}
Público: {{target}}

El primer post debe ser un gancho fuerte. Los intermedios desarrollan la idea. El último cierra con resumen y CTA. Devolvé únicamente el texto de este post listo para publicar.`;
}
