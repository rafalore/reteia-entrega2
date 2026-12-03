/**
 * agents.ts - Coworker agent task framework for the AI panel.
 *
 * Dispatches pre-defined, auditable tasks such as research, content generation,
 * RAG refresh, testing, and planning. Each task is logged and persisted through
 * the database so that human operators can review agent activity.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { generateContent, buildSystemPrompt } from './llm';
import { refreshSiteContext } from './rag';
import { createResearchJob, updateResearchJob, createGenerationJob, updateGenerationJob } from './db';
import { execSync } from 'child_process';
import { mkdirSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { logger } from './logger';

/**
 * AgentTaskType - Supported coworker agent task categories.
 */
export type AgentTaskType = 'research' | 'generate_content' | 'refresh_site_context' | 'run_tests' | 'custom' | 'plan';

/**
 * AgentTaskResult - Structured outcome returned by every agent task.
 */
export interface AgentTaskResult {
  success: boolean;
  output: string;
  logs: string[];
  error?: string;
}

function appendLog(logs: string[], message: string) {
  // Timestamp each log line and mirror it to the application logger.
  const line = `[${new Date().toISOString()}] ${message}`;
  logs.push(line);
  logger.info(`[Agent] ${line}`);
}

async function runResearch(prompt: string, userId: number, logs: string[]): Promise<AgentTaskResult> {
  appendLog(logs, 'Iniciando investigación SOTA');
  // Persist the research request so progress can be tracked in the UI.
  const job = createResearchJob(userId, prompt, 'Investigación solicitada por agente coworker');
  appendLog(logs, `Job de investigación creado: #${job.id}`);

  try {
    const defaultSystem = 'Sos un experto en ingeniería de software, arquitectura de sistemas e IA aplicada a productos digitales.';
    const researchPrompt = `Investigá el siguiente tema desde el estado del arte (SOTA): "${prompt}".

Contexto: estamos desarrollando un panel de administración en Bun + Hono + SQLite para una empresa.

Generá una respuesta en Markdown con DOS secciones claras:

## Informe SOTA
1. Resumen ejecutivo.
2. Opciones/metodologías actuales con pros y contras.
3. Herramientas, librerías o APIs recomendadas para el stack Bun/TS/SQLite.
4. Mejores prácticas y consideraciones de seguridad/escalabilidad.
5. Criterios para medir éxito.

## Plan de implementación
1. Archivos a crear o modificar (con rutas relativas a panel/src/). Sé específico.
2. Funciones/rutas/claves a implementar.
3. Migraciones de base de datos necesarias.
4. Dependencias a instalar (si aplica).
5. Pasos de prueba.

En español neutro, profesional y educado; sin lunfardo ni jerga regional.`;

    const result = await generateContent({ prompt: researchPrompt, system: buildSystemPrompt(defaultSystem), maxTokens: 3000 });
    if (!result.success) {
      updateResearchJob(job.id, { status: 'error', errorMessage: result.error });
      return { success: false, output: '', logs, error: result.error };
    }

    const reportMatch = result.text.match(/## Informe SOTA([\s\S]*?)(?=## Plan de implementación|$)/i);
    const planMatch = result.text.match(/## Plan de implementación([\s\S]*)/i);
    const report = reportMatch ? reportMatch[1].trim() : result.text;
    const plan = planMatch ? planMatch[1].trim() : '';

    const researchDir = resolve(process.cwd(), 'research');
    mkdirSync(researchDir, { recursive: true });
    // Build a filesystem-safe topic slug for the markdown report.
    const safeTopic = prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    const filePath = resolve(researchDir, `agent-research-${job.id}-${safeTopic}.md`);
    const fileContent = `# Investigación #${job.id}: ${prompt}\n\n---\n\n## Informe SOTA\n\n${report}\n\n---\n\n## Plan de implementación\n\n${plan}\n`;
    writeFileSync(filePath, fileContent, 'utf-8');

    updateResearchJob(job.id, {
      status: 'completed',
      report,
      plan,
      filePath,
      errorMessage: null,
    });

    appendLog(logs, `Investigación completada y guardada en ${filePath}`);
    return { success: true, output: `Investigación #${job.id} completada.\n\n${result.text}`, logs };
  } catch (err: any) {
    updateResearchJob(job.id, { status: 'error', errorMessage: err.message });
    return { success: false, output: '', logs, error: err.message };
  }
}

async function runGenerateContent(prompt: string, userId: number, logs: string[]): Promise<AgentTaskResult> {
  appendLog(logs, 'Iniciando generación de contenido');
  const job = createGenerationJob(userId, prompt, 'pack', {
    linkedinLength: 'standard',
    linkedinLengthText: '150-250 palabras',
    blogLength: 'standard',
    blogLengthText: '800-1200 palabras',
    tone: 'profesional',
    keywords: '',
    target: 'Profesionales del sector tecnología y telecomunicaciones',
    sources: '',
    category: 'ia',
    country: 'both',
  });
  appendLog(logs, `Job de generación creado: #${job.id}`);

  try {
    const system = 'Sos un redactor experto en tecnología, telecomunicaciones e IoT industrial. Escribís en español neutro, profesional, educado y claro. No usás lunfardo ni jerga regional.';
    const postPrompt = `Escribí un post de LinkedIn y un artículo de blog sobre: ${prompt}\n\nReglas: español neutro, profesional, sin metatexto. El post NO lleva título. El artículo lleva título con #, subtítulos y conclusión.`;

    const result = await generateContent({ prompt: postPrompt, system: buildSystemPrompt(system), maxTokens: 3000 });
    if (!result.success) {
      updateGenerationJob(job.id, { status: 'error', errorMessage: result.error });
      return { success: false, output: '', logs, error: result.error };
    }

    updateGenerationJob(job.id, { status: 'completed', postResult: result.text, articleResult: result.text });
    appendLog(logs, 'Generación completada');
    return { success: true, output: result.text, logs };
  } catch (err: any) {
    updateGenerationJob(job.id, { status: 'error', errorMessage: err.message });
    return { success: false, output: '', logs, error: err.message };
  }
}

async function runRefreshSiteContext(logs: string[]): Promise<AgentTaskResult> {
  appendLog(logs, 'Actualizando contexto RAG del sitio web');
  try {
    // Refresh the RAG context used by content-generation agents.
    const result = await refreshSiteContext();
    appendLog(logs, `Contexto actualizado: ${result.success} páginas OK, ${result.errors.length} errores`);
    return {
      success: result.errors.length === 0,
      output: `Páginas indexadas: ${result.success}. Errores: ${result.errors.join('; ') || 'ninguno'}`,
      logs,
      error: result.errors.length ? result.errors.join('; ') : undefined,
    };
  } catch (err: any) {
    return { success: false, output: '', logs, error: err.message };
  }
}

async function runTests(logs: string[]): Promise<AgentTaskResult> {
  appendLog(logs, 'Ejecutando tests y build');
  try {
    // Run the production build first to surface compile-time errors.
    execSync('bun run build', { cwd: process.cwd(), stdio: 'pipe' });
    appendLog(logs, 'Build OK');
  } catch (err: any) {
    return { success: false, output: err.stdout?.toString() || err.message, logs, error: 'Build falló' };
  }

  try {
    const testOutput = execSync('bun test', { cwd: process.cwd(), stdio: 'pipe' });
    appendLog(logs, 'Tests OK');
    return { success: true, output: testOutput.toString(), logs };
  } catch (err: any) {
    return { success: false, output: err.stdout?.toString() || err.message, logs, error: 'Tests fallaron' };
  }
}

async function runCustom(prompt: string, logs: string[]): Promise<AgentTaskResult> {
  appendLog(logs, 'Ejecutando tarea custom por LLM (solo consulta, sin modificar archivos)');
  try {
    // Restrict custom tasks to read-only LLM responses; no file or command side effects.
    const system = 'Sos un asistente experto. Respondé de forma clara y concisa. No modifiques archivos ni ejecutes comandos.';
    const result = await generateContent({ prompt, system: buildSystemPrompt(system), maxTokens: 2000 });
    if (!result.success) {
      return { success: false, output: '', logs, error: result.error };
    }
    appendLog(logs, 'Tarea custom completada');
    return { success: true, output: result.text, logs };
  } catch (err: any) {
    return { success: false, output: '', logs, error: err.message };
  }
}

async function runPlan(prompt: string, _userId: number, logs: string[]): Promise<AgentTaskResult> {
  appendLog(logs, 'Generando plan de implementación con aprobación humana');
  // Produce an implementation plan only; the runner never modifies files.
  const planPrompt = `Actuá como un arquitecto de software senior. El usuario solicitó el siguiente cambio o feature para el panel de IA (Bun + Hono + SQLite + server-side HTML):

"""${prompt}"""

Generá un plan en Markdown con DOS secciones claras:

## Resumen del cambio
Breve descripción de qué se quiere lograr, alcance y riesgos.

## Plan de implementación
1. Archivos a crear o modificar (rutas relativas a panel/src/). Sé específico.
2. Funciones/rutas/claves a implementar.
3. Migraciones de base de datos necesarias.
4. Dependencias a instalar (si aplica).
5. Pasos de prueba.

NO escribas código real ni modifiques archivos. Solo el plan. En español neutro, profesional y educado.`;

  try {
    const system = 'Sos un arquitecto de software senior. Respondé en Markdown, solo planificación, sin ejecutar cambios.';
    const result = await generateContent({ prompt: planPrompt, system: buildSystemPrompt(system), maxTokens: 3000 });
    if (!result.success) {
      return { success: false, output: '', logs, error: result.error };
    }

    appendLog(logs, 'Plan generado, pendiente de aprobación humana');
    return { success: true, output: result.text, logs };
  } catch (err: any) {
    return { success: false, output: '', logs, error: err.message };
  }
}

/**
 * executeAgentTask - Dispatch a coworker agent task by type.
 *
 * Routes the request to the appropriate runner and returns a structured
 * result with logs. Only pre-defined task types are accepted; arbitrary
 * command execution is not supported.
 *
 * @param taskType - The kind of task to execute.
 * @param prompt - User-provided instructions or topic for the task.
 * @param userId - ID of the operator who triggered the task.
 * @param _onLog - Optional real-time log callback (reserved for future use).
 * @returns Promise resolving to the task result, output, and log trail.
 */
export async function executeAgentTask(
  taskType: AgentTaskType,
  prompt: string,
  userId: number,
  _onLog?: (log: string) => void
): Promise<AgentTaskResult> {
  const logs: string[] = [];

  switch (taskType) {
    case 'research':
      return runResearch(prompt, userId, logs);
    case 'generate_content':
      return runGenerateContent(prompt, userId, logs);
    case 'refresh_site_context':
      return runRefreshSiteContext(logs);
    case 'run_tests':
      return runTests(logs);
    case 'custom':
      return runCustom(prompt, logs);
    case 'plan':
      return runPlan(prompt, userId, logs);
    default:
      // Reject unknown task types instead of falling through to an unsafe default.
      return { success: false, output: '', logs, error: `Tipo de tarea no soportado: ${taskType}` };
  }
}
