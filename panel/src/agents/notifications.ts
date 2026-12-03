/**
 * notifications.ts - Avisos al usuario del runtime agentico v2 (CW-90, slice 3).
 *
 * Cada vez que una corrida se pausa o escala a revision humana, el usuario
 * recibe UNA notificacion por corrida y tipo (el dedup natural de
 * `createNotification` une avisos identicos no leidos en la ventana de 15
 * min: el titulo lleva el id corto de la corrida, asi corridas distintas
 * generan avisos distintos). Reusa la tabla global `notifications`; no hay
 * tabla nueva.
 *
 * Todo OFF-by-default: solo el orchestrator v2 llama a estas funciones.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { createNotification, type AgentRun } from '../db';

/**
 * @summary Motivos de pausa/escalacion por los que se avisa al usuario.
 * - `budget_exhausted`: se agoto el presupuesto de la corrida o del periodo.
 * - `quota_exhausted`: se agoto la cuota mensual del plan (llamadas a la IA).
 * - `replan`: un paso fallo y la IA lo reencola con otro enfoque.
 * - `awaiting_human`: la IA no se anima a seguir sola y pide revision.
 * - `limit_exceeded`: se topo un limite DURO (tool calls, profundidad del
 *   grafo o timeout global de corrida). Es terminal: no alcanza con reanudar;
 *   hay que revisar y disparar una corrida nueva.
 */
export type AgenticNoticeKind = 'budget_exhausted' | 'quota_exhausted' | 'replan' | 'awaiting_human' | 'limit_exceeded';

const NOTICE_LINK = '/admin/docs/guides/AGENTIC_RUNTIME.md';

const KIND_LABEL: Record<AgenticNoticeKind, string> = {
  budget_exhausted: 'tarea pausada: presupuesto agotado',
  quota_exhausted: 'tarea pausada: cupo del plan agotado',
  replan: 'tarea pausada: se va a reintentar con otro enfoque',
  awaiting_human: 'tarea pausada: necesita tu revisión',
  limit_exceeded: 'tarea detenida: límite duro alcanzado',
};

/**
 * @summary Traduce el identificador interno del tope agotado a texto amigable.
 */
const DETAIL_LABEL: Record<string, string> = {
  steps: 'pasos',
  llm_calls: 'llamadas a la IA',
  tokens: 'tokens',
  tool_calls: 'llamadas a herramientas',
  tenant_budget: 'presupuesto del período',
  quota_llm_calls: 'cupo mensual de llamadas a la IA',
};

/**
 * @summary Arma el mensaje del aviso segun el motivo (espanol, tuteo).
 * @description Cada mensaje dice que paso y como reanudar; nada se publica a
 * medias en ningun caso, y eso se aclara para bajar la alarma.
 */
function noticeMessage(kind: AgenticNoticeKind, detail?: string): string {
  switch (kind) {
    case 'budget_exhausted': {
      const label = detail ? (DETAIL_LABEL[detail] ?? detail) : undefined;
      return `Se pausó una tarea de agentes porque se agotó el presupuesto de IA${label ? ` (${label})` : ''}. No se publicó nada a medias. Ajustá los topes y reanudá la tarea para que siga desde donde quedó.`;
    }
    case 'quota_exhausted': {
      const label = detail ? (DETAIL_LABEL[detail] ?? detail) : undefined;
      return `Se pausó una tarea de agentes porque se agotó el cupo de llamadas a la IA de tu plan${label ? ` (${label})` : ''}. No se publicó nada a medias. Upgradeá tu plan o esperá al mes que viene y reanudá la tarea para que siga desde donde quedó.`;
    }
    case 'replan':
      return 'Un paso de una tarea de agentes falló y la IA lo va a reintentar con otro enfoque. La tarea quedó pausada: reanudala para que siga desde donde quedó.';
    case 'awaiting_human':
      return `Una tarea de agentes necesita tu revisión: un paso falló y la IA prefirió frenar en vez de arriesgar un resultado malo. Revisá el detalle, corregí lo que haga falta y reanudá la tarea.${detail ? ` Detalle: ${detail}.` : ''}`;
    case 'limit_exceeded':
      return `Se detuvo una tarea de agentes porque alcanzó un límite de seguridad${detail ? ` (${detail})` : ''}. No se publicó nada a medias. Revisá el detalle de la corrida y dispará una tarea nueva si corresponde: este límite no se puede esquivar reanudando.`;
  }
}

/**
 * @summary Avisa al usuario que una corrida se pauso o escalo a revision humana.
 * @description Dedup por corrida + tipo: el titulo incluye los primeros 8
 * caracteres del id de corrida, asi una segunda pausa del mismo motivo en la
 * misma corrida no duplica el aviso (update de timestamp) y dos corridas
 * distintas si generan avisos separados.
 * @param run - Corrida que pauso/escalo (se usan su id y preset).
 * @param kind - Motivo de la pausa/escalacion.
 * @param detail - Dato extra legible (p. ej. que tope se agoto).
 * @returns El registro de notificacion creado o reutilizado.
 */
export function notifyAgenticRunEvent(run: AgentRun, kind: AgenticNoticeKind, detail?: string): void {
  const shortId = run.id.slice(0, 8);
  createNotification(
    'warning',
    `Agentes: ${KIND_LABEL[kind]} (${shortId})`,
    noticeMessage(kind, detail),
    NOTICE_LINK
  );
}
