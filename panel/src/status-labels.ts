/**
 * status-labels.ts - Microcopy de estados en voseo rioplatense.
 *
 * Traduce los status técnicos crudos de cuatro superficies del panel a frases
 * humanas y accionables:
 *   - publicationsPage  (publications.status: pending/success/error + draft/scheduled)
 *   - jobsListPage      (jobs.status: pending/running/done/failed/dead)
 *   - socialHealthPage  (account_health_logs.status: ok/warning/error/inactive)
 *   - reviewListPage    (drafts.status: pending/approved/rejected/published/draft)
 *
 * Cada función devuelve el status crudo cuando no lo conoce (passthrough), así
 * un estado nuevo nunca se muestra vacío. Complementa a omni-status.ts, que
 * cubre el Seguimiento omnicanal (CW-191).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/**
 * Label humano para el estado de una publicación (tabla publications y
 * variantes que llegan desde dashboards).
 */
export function publicationStatusLabel(status: string): string {
  const map: Record<string, string> = {
    pending: 'Esperando',
    success: 'Publicado',
    published: 'Publicado',
    error: 'Falló — tocá Reintentar',
    draft: 'Borrador',
    scheduled: 'Programado',
  };
  return map[status] || status;
}

/**
 * Label humano para el estado de un trabajo de la cola (jobs).
 */
export function jobStatusLabel(status: string): string {
  const map: Record<string, string> = {
    pending: 'En espera',
    queued: 'En espera',
    running: 'Trabajando…',
    done: 'Listo',
    failed: 'Falló — avisá a soporte',
    dead: 'Detenido',
  };
  return map[status] || status;
}

/**
 * Label humano para el estado de un chequeo de salud de cuenta social
 * (account_health_logs).
 */
export function healthStatusLabel(status: string): string {
  const map: Record<string, string> = {
    ok: 'Todo bien',
    warning: 'Vence pronto — se renueva sola',
    error: 'Problema de conexión — reconectá la cuenta',
    inactive: 'Sin usar',
  };
  return map[status] || status;
}

/**
 * Clase de badge coherente con el label de healthStatusLabel.
 */
export function healthBadgeClass(status: string): string {
  const map: Record<string, string> = {
    ok: 'approved',
    warning: 'pending',
    error: 'rejected',
    inactive: 'default',
  };
  return map[status] || 'default';
}

/**
 * Label humano para el estado de un borrador en revisión (drafts).
 */
export function reviewStatusLabel(status: string): string {
  const map: Record<string, string> = {
    pending: 'Para revisar',
    approved: 'Aprobado',
    rejected: 'Rechazado',
    published: 'Publicado',
    draft: 'Borrador',
  };
  return map[status] || status;
}
