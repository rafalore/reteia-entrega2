import { generateContent, buildSystemPrompt } from './llm';
import {
  getResearchRequest,
  updateResearchRequest,
  parseProposedActions,
  parseApprovedActions,
  type ResearchRequest,
  type ProposedAction,
  type ApprovedAction,
} from './db';
import { logger } from './logger';

const RESEARCH_DOMAIN_PROMPT = `Sos el AI Research Advisor del Panel IA.

Tu trabajo es investigar un tema desde el estado del arte (SOTA) y proponer mejoras concretas para el stack Bun + Hono + SQLite + server-side HTML del panel.

Reglas:
- No ejecutes cambios automáticamente en el código.
- No inventes datos, precios, fechas ni estadísticas que no estén en el contexto.
- Usá español neutro, profesional y educado.
- Preferí fuentes verificables o referencias técnicas reconocidas.
- Las propuestas deben ser accionables: indicá qué archivo/función cambiar, prioridad y riesgo.

Formato de salida obligatorio (respondé ÚNICAMENTE con este JSON válido):
{
  "summary": "string en Markdown con el resumen ejecutivo del informe",
  "sources": [
    { "title": "string", "url": "string opcional", "year": "string opcional", "note": "string opcional" }
  ],
  "proposed_actions": [
    {
      "title": "string",
      "description": "string",
      "priority": "high" | "medium" | "low",
      "risk": "high" | "medium" | "low",
      "files": ["ruta/relativa/opcional.ts"]
    }
  ]
}`;

function extractJsonBlock(text: string): string | null {
  const match = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  if (match) return match[1].trim();
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return trimmed;
  return null;
}

function safeJsonParse<T = any>(text: string): T | null {
  const block = extractJsonBlock(text);
  if (!block) return null;
  try {
    return JSON.parse(block) as T;
  } catch {
    return null;
  }
}

function buildReportMarkdown(data: {
  summary?: string;
  sources?: { title?: string; url?: string; year?: string; note?: string }[];
  proposed_actions?: ProposedAction[];
}): string {
  const summary = data.summary || 'No se generó un resumen.';
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const actions = Array.isArray(data.proposed_actions) ? data.proposed_actions : [];

  const sourcesMd = sources.length
    ? sources
        .map((s) => {
          const title = s.title || 'Fuente';
          const urlPart = s.url ? ` — [${s.url}](${s.url})` : '';
          const yearPart = s.year ? ` (${s.year})` : '';
          const notePart = s.note ? `: ${s.note}` : '';
          return `- **${title}**${yearPart}${urlPart}${notePart}`;
        })
        .join('\n')
    : '- Fuentes consultadas internamente (no se encontraron referencias externas verificables).';

  const actionsMd = actions.length
    ? actions
        .map((a) => {
          const files = Array.isArray(a.files) && a.files.length ? ` · Archivos: \`${a.files.join('`, `')}\`` : '';
          return `- **${a.title}** (prioridad *${a.priority}*, riesgo *${a.risk}*): ${a.description}${files}`;
        })
        .join('\n')
    : '- No se generaron propuestas de acción.';

  return `# Resumen\n\n${summary}\n\n## Fuentes\n\n${sourcesMd}\n\n## Propuestas de acción\n\n${actionsMd}\n\n<!-- actions-json -->\n\n\`\`\`json\n${JSON.stringify(actions, null, 2)}\n\`\`\`\n`;
}

export async function conductResearch(requestId: number): Promise<ResearchRequest> {
  const request = getResearchRequest(requestId);
  if (!request) {
    throw new Error(`Research request ${requestId} not found`);
  }

  updateResearchRequest(requestId, { status: 'researching' });

  try {
    const system = buildSystemPrompt(RESEARCH_DOMAIN_PROMPT);
    const prompt = `Investigá el siguiente tema desde el estado del arte (SOTA) y proponé mejoras concretas para el panel.

Tema: "${request.topic}"
${request.scope ? `Alcance: ${request.scope}` : ''}

Respondé ÚNICAMENTE con el objeto JSON especificado en las instrucciones del sistema.`;

    let result = await generateContent({ prompt, system, maxTokens: 4000 });

    if (!result.success) {
      logger.warn('[ResearchAdvisor] Initial provider failed, trying fallback:', result.error);
      result = await generateContent({ prompt, system, maxTokens: 4000 });
    }

    if (!result.success) {
      updateResearchRequest(requestId, {
        status: 'completed',
        report: `No se pudo completar la investigación: ${result.error}`,
        proposedActions: [],
      });
      return getResearchRequest(requestId)!;
    }

    const data = safeJsonParse<{
      summary?: string;
      sources?: { title?: string; url?: string; year?: string; note?: string }[];
      proposed_actions?: ProposedAction[];
    }>(result.text);

    let report: string;
    let actions: ProposedAction[];

    if (data && (data.summary || Array.isArray(data.proposed_actions))) {
      report = buildReportMarkdown(data);
      actions = Array.isArray(data.proposed_actions) ? data.proposed_actions : [];
    } else {
      report = result.text;
      actions = generateProposedActions(report);
    }

    updateResearchRequest(requestId, {
      status: 'completed',
      report,
      proposedActions: actions,
    });
  } catch (err: any) {
    logger.error('[ResearchAdvisor] conductResearch error', err);
    updateResearchRequest(requestId, {
      status: 'completed',
      report: `Error durante la investigación: ${err.message || 'Error inesperado'}`,
      proposedActions: [],
    });
  }

  return getResearchRequest(requestId)!;
}

export function generateProposedActions(report: string): ProposedAction[] {
  const data = safeJsonParse<{ proposed_actions?: ProposedAction[] } | ProposedAction[]>(report);
  if (Array.isArray(data)) {
    return data.filter(isValidAction);
  }
  if (data && Array.isArray(data.proposed_actions)) {
    return data.proposed_actions.filter(isValidAction);
  }

  // Fallback: intentar extraer acciones de listas Markdown con el formato del informe.
  const actions: ProposedAction[] = [];
  const lines = report.split('\n');
  for (const line of lines) {
    const match = line.match(/^-\s+\*\*([^*]+)\*\*\s*\(prioridad\s*\*(\w+)\*,\s*riesgo\s*\*(\w+)\*\):\s*(.+)$/);
    if (match) {
      actions.push({
        title: match[1].trim(),
        description: match[4].trim(),
        priority: normalizePriority(match[2]),
        risk: normalizeRisk(match[3]),
      });
    }
  }
  return actions;
}

function isValidAction(a: any): a is ProposedAction {
  return (
    a &&
    typeof a.title === 'string' &&
    typeof a.description === 'string' &&
    ['high', 'medium', 'low'].includes(a.priority) &&
    ['high', 'medium', 'low'].includes(a.risk)
  );
}

function normalizePriority(value: string): ProposedAction['priority'] {
  const v = value.toLowerCase();
  if (v === 'high' || v === 'alta') return 'high';
  if (v === 'low' || v === 'baja') return 'low';
  return 'medium';
}

function normalizeRisk(value: string): ProposedAction['risk'] {
  const v = value.toLowerCase();
  if (v === 'high' || v === 'alto') return 'high';
  if (v === 'low' || v === 'bajo') return 'low';
  return 'medium';
}

export function approveAction(requestId: number, actionIndex: number): ResearchRequest {
  const request = getResearchRequest(requestId);
  if (!request) {
    throw new Error(`Research request ${requestId} not found`);
  }

  const proposed = parseProposedActions(request);
  const approved = parseApprovedActions(request);

  if (actionIndex < 0 || actionIndex >= proposed.length) {
    throw new Error(`Índice de propuesta inválido: ${actionIndex}`);
  }

  const action = proposed[actionIndex];
  const alreadyApproved = approved.some(
    (a) => a.title === action.title && a.description === action.description
  );
  if (alreadyApproved) {
    throw new Error('La propuesta ya fue aprobada');
  }

  const approvedAction: ApprovedAction = {
    ...action,
    approved_at: new Date().toISOString(),
  };

  approved.push(approvedAction);
  updateResearchRequest(requestId, { approvedActions: approved });
  return getResearchRequest(requestId)!;
}
