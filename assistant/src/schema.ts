/**
 * @file schema.ts
 * @brief Output contract for the assistant (GenUI whitelist, zod-validated).
 *
 * @description
 * The LLM never emits free HTML: it selects a `component_key` from a closed
 * whitelist (`card`, `tabla`, `formulario`, `lista`, `calendario`, `vacio`,
 * `texto`) plus a validated payload. This kills LLM10 (Improper Output Handling) and
 * UI injection at the root (plan §1.1). Anything that does not validate is
 * rejected and the orchestrator falls back to a safe `vacio` answer.
 *
 * Related files:
 *   - `orchestrator.ts`: validates every provider response through here.
 *   - `master-prompt.ts`: instructs the model to emit exactly this shape.
 */

import { z } from 'zod';

/** Closed component whitelist (plan §1.1). */
export const COMPONENT_KEYS = ['card', 'tabla', 'formulario', 'lista', 'calendario', 'vacio', 'texto'] as const;
export type ComponentKey = (typeof COMPONENT_KEYS)[number];

const safeText = (max: number) =>
  z
    .string()
    // Strip control characters (keep \n) so no raw control bytes reach the client.
    .transform((s) => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').slice(0, max));

/**
 * AssistantAnswer - The only shape the chat endpoint ever returns.
 * `payload` is component-specific data; it is passed through as plain JSON
 * (never rendered raw) and size-capped.
 */
export const assistantAnswerSchema = z.object({
  component_key: z.enum(COMPONENT_KEYS),
  /** Main answer text (Markdown, rendered as text by the widget). */
  texto: safeText(4000),
  /** Source doc ids (page URLs) supporting the answer; empty in `vacio` mode. */
  fuentes: z.array(z.string().max(500)).max(10).default([]),
  /** Detected visitor intent (short slug, analytics-ready). */
  intencion: safeText(120).default('consulta'),
  /** Component-specific payload (card hrefs, list items, form config...). */
  payload: z.record(z.unknown()).default({}),
});

export type AssistantAnswer = z.infer<typeof assistantAnswerSchema>;

/** Exact payload contract per component (validated leniently on top). */
export const cardPayloadSchema = z.object({
  title: z.string().max(200).optional(),
  href: z.string().max(1000).optional(),
});

export const listaPayloadSchema = z.object({
  items: z.array(z.string().max(500)).max(20).default([]),
});

export const tablaPayloadSchema = z.object({
  columns: z.array(z.string().max(100)).max(10).default([]),
  rows: z.array(z.array(z.string().max(500)).max(10)).max(50).default([]),
});

export const formularioPayloadSchema = z.object({
  kind: z.literal('lead').default('lead'),
  cta: z.string().max(200).optional(),
});

/**
 * Extract the first JSON object from a model response. Models often wrap the
 * answer in ```json fences or add prose around it; we cut from the first `{`
 * to the last `}`.
 */
export function extractJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return raw.slice(start, end + 1);
}

/**
 * validateAssistantAnswer - Parse and validate a raw model output.
 * @param raw - Raw text returned by the provider.
 * @returns The validated answer, or null when the output does not conform.
 */
export function validateAssistantAnswer(raw: string): AssistantAnswer | null {
  const json = extractJsonObject(raw);
  if (!json) return null;
  try {
    const parsed = assistantAnswerSchema.safeParse(JSON.parse(json));
    if (!parsed.success) return null;
    return normalizeAnswer(parsed.data);
  } catch {
    return null;
  }
}

/**
 * Normalize a validated answer: ensure component payload minimal contracts
 * and drop non-finite junk. Validation errors inside an optional payload
 * degrade to an empty payload instead of rejecting the whole answer.
 */
export function normalizeAnswer(answer: AssistantAnswer): AssistantAnswer {
  const out: AssistantAnswer = { ...answer, payload: { ...answer.payload } };
  switch (out.component_key) {
    case 'card': {
      const parsed = cardPayloadSchema.safeParse(out.payload);
      out.payload = parsed.success ? parsed.data : {};
      break;
    }
    case 'lista': {
      const parsed = listaPayloadSchema.safeParse(out.payload);
      out.payload = parsed.success ? parsed.data : { items: [] };
      break;
    }
    case 'tabla': {
      const parsed = tablaPayloadSchema.safeParse(out.payload);
      out.payload = parsed.success ? parsed.data : { columns: [], rows: [] };
      break;
    }
    case 'formulario': {
      const parsed = formularioPayloadSchema.safeParse(out.payload);
      out.payload = parsed.success ? parsed.data : { kind: 'lead' };
      break;
    }
    default:
      out.payload = {};
  }
  // `vacio` answers never claim sources (anti-hallucination invariant).
  if (out.component_key === 'vacio') out.fuentes = [];
  return out;
}

/** Build the safe degraded answer used when providers fail or output is invalid. */
export function degradedAnswer(texto: string): AssistantAnswer {
  return {
    component_key: 'vacio',
    texto,
    fuentes: [],
    intencion: 'degradado',
    payload: {},
  };
}

/**
 * vacioToFormulario - CW-150 handoff: a model `vacio` answer (no RAG context
 * or out of scope) becomes the consulta/lead form so the visitor always has
 * a next step instead of a dead end. The model text is kept as the form
 * intro; sources stay empty (the anti-hallucination invariant is preserved).
 */
export function vacioToFormulario(answer: AssistantAnswer): AssistantAnswer {
  return {
    ...answer,
    component_key: 'formulario',
    fuentes: [],
    payload: { kind: 'lead', cta: 'Dejá tus datos y te contacta el equipo' },
  };
}
