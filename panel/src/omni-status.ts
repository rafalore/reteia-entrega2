/**
 * omni-status.ts - Estados humanos del Seguimiento omnicanal.
 *
 * Traduce los status técnicos de omni_drafts, publications y los handoffs
 * a Mailing Studio a frases en voseo rioplatense, listas para mostrar en la
 * lista unificada de seguimiento del hub omnicanal (CW-191).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/** Contexto opcional para enriquecer el estado humano. */
export interface HumanStatusContext {
  /** Canal (omni o de publications) para el detalle de error por red. */
  channel?: string | null;
  /** scheduled_at ('YYYY-MM-DD HH:MM:SS' naive UTC) cuando aplica. */
  scheduledAt?: string | null;
  /** Mensaje técnico del error de publicación (omni_drafts.publish_error o publications.error_message). */
  publishError?: string | null;
}

/** Mapeo canal → nombre corto de red para mensajes de error. */
const CHANNEL_LABELS: Record<string, string> = {
  linkedin_personal: 'LinkedIn',
  linkedin_page: 'LinkedIn',
  linkedin_community: 'LinkedIn',
  twitter: 'X',
  x: 'X',
  facebook_page: 'Facebook',
  facebook: 'Facebook',
  instagram: 'Instagram',
  bluesky: 'Bluesky',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
  google_business: 'Google Business',
  youtube: 'YouTube',
  threads: 'Threads',
  whatsapp: 'WhatsApp',
  mastodon: 'Mastodon',
  blog: 'Blog',
  email: 'Mailing Studio',
};

/**
 * Nombre corto y legible de una red/canal para los mensajes de estado.
 */
export function channelLabel(channel?: string | null): string {
  if (!channel) return 'tu canal';
  return CHANNEL_LABELS[channel] || channel.charAt(0).toUpperCase() + channel.slice(1);
}

/**
 * Formatea scheduled_at (naive UTC) en español rioplatense.
 * Devuelve null si la fecha no es parseable.
 */
function formatScheduledAt(scheduledAt: string): { fecha: string; hora: string } | null {
  const iso = scheduledAt.replace(' ', 'T');
  const date = new Date(iso.endsWith('Z') ? iso : iso + 'Z');
  if (isNaN(date.getTime())) return null;
  const fecha = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long', year: 'numeric',
  }).format(date);
  const hora = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(date);
  return { fecha, hora };
}

/**
 * humanStatus - Estado técnico → frase humana en voseo rioplatense.
 *
 * Mapeos:
 * - draft → 📝 "Borrador — falta que lo apruebes"
 * - approved → 👍 "Aprobado — elegí cuándo sale"
 * - scheduled → 🕐 "Programado para el {fecha} a las {hora}" (es-AR, fallback genérico)
 * - published → ✅ "Publicado"
 * - publish_error / error → ❌ "Falló al publicar" (con red: "Falló: revisá la conexión de {red}")
 * - handoff → 📬 "Entregado al Mailing Studio"
 * - pending (publications) → 🕐 "En la cola de publicación"
 */
export function humanStatus(status: string, ctx: HumanStatusContext = {}): string {
  switch (status) {
    case 'draft':
      return '📝 Borrador — falta que lo apruebes';
    case 'approved':
      return '👍 Aprobado — elegí cuándo sale';
    case 'scheduled': {
      const when = ctx.scheduledAt ? formatScheduledAt(ctx.scheduledAt) : null;
      return when
        ? `🕐 Programado para el ${when.fecha} a las ${when.hora}`
        : '🕐 Programado';
    }
    case 'published':
    case 'success':
      return '✅ Publicado';
    case 'publish_error':
    case 'error': {
      const network = channelLabel(ctx.channel);
      return network === 'tu canal'
        ? '❌ Falló al publicar'
        : `❌ Falló: revisá la conexión de ${network}`;
    }
    case 'pending':
      return '🕐 En la cola de publicación';
    case 'handoff':
      return '📬 Entregado al Mailing Studio';
    default:
      return status;
  }
}
