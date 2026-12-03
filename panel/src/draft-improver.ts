import { generateContent } from './llm';
import { logger } from './logger';

export type ImproveMode =
  | 'engagement'
  | 'shorter'
  | 'longer'
  | 'professional'
  | 'casual'
  | 'correct'
  | 'cta';

export interface ImproveOptions {
  mode: ImproveMode;
  extraInstruction?: string;
}

export interface ImproveResult {
  success: boolean;
  title?: string;
  content?: string;
  error?: string;
}

const MODE_LABELS: Record<ImproveMode, string> = {
  engagement: 'aumentar engagement y gancho',
  shorter: 'hacerlo más corto y directo',
  longer: 'ampliar con más detalles y ejemplos',
  professional: 'tono más profesional e institucional',
  casual: 'tono más cercano y conversacional',
  correct: 'corregir errores y mejorar claridad',
  cta: 'fortalecer el llamado a la acción',
};

export async function improveDraft(
  title: string,
  content: string,
  options: ImproveOptions,
): Promise<ImproveResult> {
  const modeLabel = MODE_LABELS[options.mode] || 'mejorar el contenido';

  const system = `Sos un editor senior de contenido digital. Tu tarea es reescribir un borrador para ${modeLabel}.
Reglas:
- Mantené la idea central y los datos correctos.
- No inventes hechos ni estadísticas.
- Usá español neutro, profesional y educado.
- No uses metatexto como "Aquí tienes" ni "Espero que te sirva".
- Respondé ÚNICAMENTE con un objeto JSON con las claves "title" y "content".`;

  const prompt = `Reescribí el siguiente borrador para ${modeLabel}.
${options.extraInstruction ? `Instrucción adicional: ${options.extraInstruction}` : ''}

TÍTULO ACTUAL:
${title}

CONTENIDO ACTUAL:
${content}

Respondé con un JSON válido:
{
  "title": "nuevo título",
  "content": "nuevo contenido en markdown"
}`;

  try {
    const result = await generateContent({ prompt, system, maxTokens: 2500 });
    if (!result.success || !result.text) {
      return { success: false, error: result.error || 'La IA no generó una mejora.' };
    }

    const text = result.text.trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { success: false, error: 'La respuesta no contiene JSON válido.' };
    }

    const parsed = JSON.parse(jsonMatch[0]);
    if (!parsed.title || !parsed.content) {
      return { success: false, error: 'La respuesta no incluye título y contenido.' };
    }

    return {
      success: true,
      title: String(parsed.title).trim(),
      content: String(parsed.content).trim(),
    };
  } catch (err: any) {
    logger.error('[improveDraft] error:', err.message);
    return { success: false, error: `Error generando mejora: ${err.message}` };
  }
}
