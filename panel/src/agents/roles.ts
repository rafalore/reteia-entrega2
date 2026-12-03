import { getPromptByName } from '../db';
import { generateContent, buildSystemPrompt, buildMasterSystemPrompt } from '../llm';
import { logger } from '../logger';

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key) => vars[key] ?? '');
}

function contextToVars(context: Record<string, any>): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(context)) {
    if (value === null || value === undefined) {
      vars[key] = '';
    } else if (typeof value === 'string') {
      vars[key] = value;
    } else {
      vars[key] = JSON.stringify(value);
    }
  }
  return vars;
}

async function runAgent(
  name: string,
  promptName: string,
  context: Record<string, any>,
  llmConfigId: number | undefined,
  maxTokens: number,
  systemPromptName?: string
): Promise<{ success: boolean; text: string; error?: string }> {
  const promptTemplate = getPromptByName(promptName);
  if (!promptTemplate) {
    logger.warn(`[agents/roles] Prompt no encontrado: ${promptName}`);
  }

  const systemTemplate = systemPromptName ? getPromptByName(systemPromptName) : undefined;
  // CW-95 P3: sin systemPromptName se usa el master pelado (sin duplicarlo
  // como dominio); con override se appendea el master custom como dominio.
  const system = systemPromptName
    ? buildSystemPrompt(systemTemplate?.content || '')
    : buildMasterSystemPrompt();
  const prompt = interpolateTemplate(promptTemplate?.content || `Ejecutá el rol de ${name}. Contexto: {{context}}`, {
    ...contextToVars(context),
    context: JSON.stringify(context),
  });

  const result = await generateContent({ prompt, system, configId: llmConfigId, maxTokens });
  if (!result.success) {
    logger.error(`[agents/roles] Error en ${name}:`, result.error);
  }
  return result;
}

export async function StrategistAgent(
  context: Record<string, any>,
  llmConfigId?: number
): Promise<Record<string, any> | { text: string }> {
  const result = await runAgent('StrategistAgent', 'agent_strategist', context, llmConfigId, 2000, 'system_master');
  if (!result.success) {
    return { text: '' };
  }
  try {
    return JSON.parse(result.text) as Record<string, any>;
  } catch (e: any) {
    logger.warn('[agents/roles] StrategistAgent no devolvió JSON válido:', e.message);
    return { text: result.text };
  }
}

export async function WriterAgent(
  context: Record<string, any>,
  llmConfigId?: number
): Promise<string> {
  const result = await runAgent('WriterAgent', 'agent_writer', context, llmConfigId, 2000, 'system_master');
  return result.success ? result.text : '';
}

export async function DesignerAgent(
  context: Record<string, any>,
  llmConfigId?: number
): Promise<string> {
  const result = await runAgent('DesignerAgent', 'agent_designer', context, llmConfigId, 1200, 'system_master');
  return result.success ? result.text : '';
}

export async function CommunityManagerAgent(
  context: Record<string, any>,
  llmConfigId?: number
): Promise<string> {
  const result = await runAgent('CommunityManagerAgent', 'agent_community_manager', context, llmConfigId, 1200, 'system_master');
  return result.success ? result.text : '';
}

export async function AnalystAgent(
  context: Record<string, any>,
  llmConfigId?: number
): Promise<Record<string, any> | { text: string }> {
  const result = await runAgent('AnalystAgent', 'agent_analyst', context, llmConfigId, 2000, 'system_master');
  if (!result.success) {
    return { text: '' };
  }
  try {
    return JSON.parse(result.text) as Record<string, any>;
  } catch (e: any) {
    logger.warn('[agents/roles] AnalystAgent no devolvió JSON válido:', e.message);
    return { text: result.text };
  }
}
