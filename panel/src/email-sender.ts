import { assertAgentEnabled } from './agent-killswitch';
import {
  db,
  getAllEmailConfigs,
  getEmailConfigById,
  getEmailCampaignById,
  getEmailSettings,
  updateEmailCampaignStatus,
  updateEmailConfig,
  getDraftById,
  type EmailConfig as DbEmailConfig,
  type EmailCampaign as DbEmailCampaign,
  type EmailAudienceSegment,
} from './db';
import { sendEmailSmtp, type SmtpConfig } from './smtp';
import { markdownToHtml } from './markdown';
import { htmlToPlainText } from './html-utils';
import { decryptSecret } from './crypto';
import { logger } from './logger';
import { getEffectiveBrand } from './brand';
import { hasFeature } from './features';
import { config } from './config';
import { assertUrlAllowed, pinnedFetch } from './security';
import { runWithTenantScope } from './tenant-scope';

export type EmailSenderResult = {
  success: boolean;
  provider?: string;
  error?: string;
};

export type EmailConfig = DbEmailConfig;
export type EmailCampaign = DbEmailCampaign;
export type AudienceSegment = EmailAudienceSegment;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  textBody: string;
  htmlBody?: string;
  fromAddress?: string;
  fromName?: string;
  replyTo?: string;
  cc?: string | string[];
  bcc?: string | string[];
}

function normalizeRecipients(recipient: string | string[]): string[] {
  return Array.isArray(recipient) ? recipient : [recipient];
}

function getApiKey(config: EmailConfig): string {
  return decryptSecret(config.api_key_encrypted) || '';
}

function getFrom(config: EmailConfig, options?: SendEmailOptions): { address: string; name: string } {
  return {
    address: options?.fromAddress || config.from_email,
    name: options?.fromName || config.from_name,
  };
}

async function sendWithBrevo(config: EmailConfig, options: SendEmailOptions): Promise<EmailSenderResult> {
  const key = getApiKey(config);
  if (!key) return { success: false, provider: 'brevo', error: 'API key no configurada' };

  const from = getFrom(config, options);
  const body: any = {
    sender: { email: from.address, name: from.name },
    to: normalizeRecipients(options.to).map(email => ({ email })),
    subject: options.subject,
    textContent: options.textBody,
  };
  if (options.htmlBody) body.htmlContent = options.htmlBody;
  if (options.replyTo) body.replyTo = { email: options.replyTo };
  if (options.cc) body.cc = normalizeRecipients(options.cc).map(email => ({ email }));
  if (options.bcc) body.bcc = normalizeRecipients(options.bcc).map(email => ({ email }));

  try {
    const res = await (config.endpoint ? pinnedFetch : fetch)(config.endpoint || 'https://api.brevo.com/v3/smtp/email', {
      redirect: 'manual',
      method: 'POST',
      headers: { 'api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status >= 200 && res.status < 300) return { success: true, provider: 'brevo' };
    const text = await res.text().catch(() => 'Unknown error');
    return { success: false, provider: 'brevo', error: `HTTP ${res.status}: ${text}` };
  } catch (err: any) {
    return { success: false, provider: 'brevo', error: err.message };
  }
}

async function sendWithResend(config: EmailConfig, options: SendEmailOptions): Promise<EmailSenderResult> {
  const key = getApiKey(config);
  if (!key) return { success: false, provider: 'resend', error: 'API key no configurada' };

  const from = getFrom(config, options);
  const body: any = {
    from: `${from.name} <${from.address}>`,
    to: normalizeRecipients(options.to),
    subject: options.subject,
    text: options.textBody,
  };
  if (options.htmlBody) body.html = options.htmlBody;
  if (options.replyTo) body.reply_to = options.replyTo;
  if (options.cc) body.cc = normalizeRecipients(options.cc);
  if (options.bcc) body.bcc = normalizeRecipients(options.bcc);

  try {
    const res = await (config.endpoint ? pinnedFetch : fetch)(config.endpoint || 'https://api.resend.com/emails', {
      redirect: 'manual',
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status >= 200 && res.status < 300) return { success: true, provider: 'resend' };
    const text = await res.text().catch(() => 'Unknown error');
    return { success: false, provider: 'resend', error: `HTTP ${res.status}: ${text}` };
  } catch (err: any) {
    return { success: false, provider: 'resend', error: err.message };
  }
}

async function sendWithMailchimp(config: EmailConfig, options: SendEmailOptions): Promise<EmailSenderResult> {
  const key = getApiKey(config);
  if (!key) return { success: false, provider: 'mailchimp', error: 'API key no configurada' };

  const from = getFrom(config, options);
  const body = {
    key,
    message: {
      from_email: from.address,
      from_name: from.name,
      to: normalizeRecipients(options.to).map(email => ({ email, type: 'to' })),
      subject: options.subject,
      text: options.textBody,
      html: options.htmlBody,
    },
  };

  try {
    const res = await (config.endpoint ? pinnedFetch : fetch)(config.endpoint || 'https://mandrillapp.com/api/1.0/messages/send.json', {
      redirect: 'manual',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status >= 200 && res.status < 300) return { success: true, provider: 'mailchimp' };
    const text = await res.text().catch(() => 'Unknown error');
    return { success: false, provider: 'mailchimp', error: `HTTP ${res.status}: ${text}` };
  } catch (err: any) {
    return { success: false, provider: 'mailchimp', error: err.message };
  }
}

async function sendWithSmtp(config: EmailConfig, options: SendEmailOptions): Promise<EmailSenderResult> {
  const settings = getEmailSettings();
  if (!settings) return { success: false, provider: 'smtp', error: 'SMTP settings no configuradas en /admin/email' };

  const cfg: SmtpConfig = {
    host: settings.smtp_host,
    port: settings.smtp_port,
    user: settings.smtp_user,
    pass: settings.smtp_pass,
    secure: !!settings.smtp_secure,
    fromAddress: config.from_email || settings.from_address,
    fromName: config.from_name || settings.from_name,
  };

  const to = normalizeRecipients(options.to);
  try {
    for (const recipient of to) {
      await sendEmailSmtp(cfg, recipient, options.subject, options.textBody, options.htmlBody);
    }
    return { success: true, provider: 'smtp' };
  } catch (err: any) {
    return { success: false, provider: 'smtp', error: err.message };
  }
}

async function sendWithProvider(config: EmailConfig, options: SendEmailOptions): Promise<EmailSenderResult> {
  // SSRF guard: a custom endpoint is user-supplied; block private/loopback targets (fail-closed).
  if (config.endpoint) {
    const ssrfError = await assertUrlAllowed(config.endpoint);
    if (ssrfError) return { success: false, provider: config.provider, error: ssrfError };
  }
  switch (config.provider) {
    case 'brevo':
      return sendWithBrevo(config, options);
    case 'resend':
      return sendWithResend(config, options);
    case 'mailchimp':
      return sendWithMailchimp(config, options);
    case 'smtp':
      return sendWithSmtp(config, options);
    case 'reteiamailing':
      // Reteia mailing has no verified single-send API; it sends through campaigns.
      return {
        success: false,
        provider: 'reteiamailing',
        error: 'Reteia mailing envía mediante campañas: usá /admin/settings/envialosimple/campaigns',
      };
    default:
      return { success: false, provider: config.provider, error: `Proveedor desconocido: ${config.provider}` };
  }
}

export async function sendTestEmail(
  config: EmailConfig,
  to: string,
  content?: { subject: string; html: string },
): Promise<EmailSenderResult> {
  const brand = getEffectiveBrand();
  const whiteLabel = await hasFeature('white_label');
  const senderName = whiteLabel ? (brand.company_name || brand.panel_title || 'Panel') : 'Reteia';
  // Draft test: send the draft's own subject/body when provided; otherwise a generic connection test.
  const result = await sendWithProvider(config, content ? {
    to,
    subject: content.subject,
    textBody: htmlToPlainText(content.html),
    htmlBody: content.html,
  } : {
    to,
    subject: `Test de conexión - ${senderName}`,
    textBody: `Este es un email de prueba enviado desde el panel de ${senderName}. Si lo recibiste, la configuración funciona correctamente.`,
    htmlBody: `<p>Este es un email de prueba enviado desde el panel de <strong>${escapeHtml(senderName)}</strong>. Si lo recibiste, la configuración funciona correctamente.</p>`,
  });
  if (result.success) {
    updateEmailConfig(config.id, { testSentAt: new Date().toISOString() });
  }
  return result;
}

function parseAudience(audienceJson: string): AudienceSegment[] {
  try {
    return JSON.parse(audienceJson || '[]') as AudienceSegment[];
  } catch {
    return [];
  }
}

function parseSubjectVariants(subjectVariants: string): string[] {
  try {
    return JSON.parse(subjectVariants || '[]') as string[];
  } catch {
    return [];
  }
}

function pickSubject(campaign: EmailCampaign): string {
  const variants = parseSubjectVariants(campaign.subject_variants);
  if (variants.length === 0) return campaign.subject;
  const idx = Math.floor(Math.random() * (variants.length + 1));
  return idx === 0 ? campaign.subject : variants[idx - 1];
}

/**
 * Resuelve el header_image de una campaña a una URL absoluta servida por el
 * panel (mismo criterio que publicImageUrl en index.ts). Las URLs ya
 * absolutas (http/https) se devuelven sin tocar.
 */
export function resolveCampaignHeaderImageUrl(headerImage: string): string {
  if (/^https?:\/\//i.test(headerImage)) return headerImage;
  const base = config.panelUrl.replace(/\/$/, '');
  return `${base}${headerImage.startsWith('/') ? '' : '/'}${headerImage}`;
}

/**
 * renderCampaignBody - HTML/texto del cuerpo del email.
 *
 * CW-172: si la campaña trae `header_image` (elegida en el wizard de
 * lanzamiento), se inyecta un header visual al tope del HTML. El texto plano
 * se genera sin ese header (la imagen no aporta contenido textual).
 */
export function renderCampaignBody(
  draft: { title: string; content: string; content_html?: string | null },
  headerImage?: string | null
): { html: string; text: string } {
  const bodyHtml = draft.content_html || markdownToHtml(draft.content || '');
  const text = htmlToPlainText(bodyHtml);
  if (!headerImage) return { html: bodyHtml, text };
  const headerHtml = `<img src="${escapeHtml(resolveCampaignHeaderImageUrl(headerImage))}" alt="" style="width:100%;max-width:600px;display:block;margin:0 auto;border-radius:8px;">`;
  return { html: headerHtml + bodyHtml, text };
}

export async function sendCampaign(campaign: EmailCampaign): Promise<EmailSenderResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  const config = getEmailConfigById(campaign.provider_id);
  if (!config) {
    updateEmailCampaignStatus(campaign.id, 'error', { metrics: { error: 'Proveedor no encontrado' } });
    return { success: false, error: 'Proveedor de email no encontrado' };
  }
  if (!config.enabled) {
    updateEmailCampaignStatus(campaign.id, 'error', { metrics: { error: 'Proveedor deshabilitado' } });
    return { success: false, error: 'El proveedor de email está deshabilitado' };
  }

  const draft = getDraftById(campaign.draft_id);
  if (!draft) {
    updateEmailCampaignStatus(campaign.id, 'error', { metrics: { error: 'Borrador no encontrado' } });
    return { success: false, error: 'Borrador no encontrado' };
  }

  const audience = parseAudience(campaign.audience_json);
  if (audience.length === 0) {
    updateEmailCampaignStatus(campaign.id, 'error', { metrics: { error: 'Audiencia vacía' } });
    return { success: false, error: 'La audiencia de la campaña está vacía' };
  }

  updateEmailCampaignStatus(campaign.id, 'sending');

  const subject = pickSubject(campaign);
  const { html, text } = renderCampaignBody(draft, campaign.header_image);
  const toList = audience.map(a => a.email).filter(Boolean);

  const result = await sendWithProvider(config, {
    to: toList,
    subject,
    textBody: text,
    htmlBody: html,
  });

  const metrics = {
    sent: result.success ? toList.length : 0,
    failed: result.success ? 0 : toList.length,
    subject_used: subject,
    provider: config.provider,
    error: result.error,
  };

  if (result.success) {
    updateEmailCampaignStatus(campaign.id, 'sent', { sentAt: new Date().toISOString(), metrics });
    logger.info(`[email-sender] Campaña ${campaign.id} enviada vía ${config.provider} a ${toList.length} destinatarios`);
  } else {
    updateEmailCampaignStatus(campaign.id, 'error', { metrics });
    logger.warn(`[email-sender] Campaña ${campaign.id} falló: ${result.error}`);
  }

  return result;
}

export async function scheduleCampaign(campaign: EmailCampaign, scheduledAt: string): Promise<EmailCampaign> {
  db.prepare('UPDATE email_campaigns SET scheduled_at = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    scheduledAt,
    'scheduled',
    campaign.id
  );
  return getEmailCampaignById(campaign.id)!;
}

/**
 * scheduledAtIsDue - Indica si un timestamp programado ya venció.
 *
 * CW-172: las campañas 'scheduled' se comparan con "ahora" en formato
 * `YYYY-MM-DD HH:MM:SS` (mismo criterio que `datetime('now')` de SQLite).
 * Acepta valores ISO (`2026-10-20T18:00:00.000Z` o `...T18:00` sin offset)
 * normalizándolos a ese formato; las cadenas sin offset se interpretan como
 * UTC naive para mantener consistencia con la cola de publicaciones.
 */
function scheduledAtIsDue(value: string | null | undefined): boolean {
  if (!value) return false;
  const normalized = String(value).trim().replace('T', ' ');
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  return normalized <= now;
}

/**
 * processDueEmailCampaigns - Envía las campañas programadas ya vencidas.
 *
 * CW-172: las campañas agendadas desde el composer quedaban en
 * `status = 'scheduled'` pero ningún proceso las enviaba (las publicaciones
 * de redes sí tienen su tick vía `publishScheduledPosts`). Este procesador
 * cubre esa brecha con el mismo patrón: tick cada 60s en index.ts que
 * delega cada campaña vencida a `sendCampaign` (que ya registra éxito/error
 * y métricas sobre la campaña).
 *
 * @returns Contadores de campañas procesadas, enviadas y con error.
 */
export async function processDueEmailCampaigns(): Promise<{ processed: number; sent: number; errors: number }> {
  const due = db.prepare(`
    SELECT * FROM email_campaigns
    WHERE status = 'scheduled' AND scheduled_at IS NOT NULL
  `).all() as EmailCampaign[];

  let processed = 0;
  let sent = 0;
  let errors = 0;
  for (const campaign of due) {
    if (!scheduledAtIsDue(campaign.scheduled_at)) continue;
    processed += 1;
    try {
      // Background job: run each campaign inside its own tenant scope (1013 LOW).
      const result = await runWithTenantScope((campaign as { tenant_id?: string | null }).tenant_id ?? null, () => sendCampaign(campaign));
      if (result.success) sent += 1;
      else errors += 1;
    } catch (err: any) {
      errors += 1;
      logger.error(`[email-sender] Error procesando campaña programada ${campaign.id}:`, err?.message || err);
      try {
        updateEmailCampaignStatus(campaign.id, 'error', { metrics: { error: err?.message || 'Error inesperado' } });
      } catch {
        // Estado ya actualizado por sendCampaign o la tabla no existe: no bloquear el resto.
      }
    }
  }
  return { processed, sent, errors };
}

// Backward compatibility: legacy sendEmail tries active email_configs in order.
export async function sendEmail(options: SendEmailOptions): Promise<EmailSenderResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  const configs = getAllEmailConfigs().filter(c => c.enabled);
  if (configs.length === 0) {
    return { success: false, error: 'No hay configuraciones de email activas. Configurá una en /admin/email-configs.' };
  }

  for (const config of configs) {
    const result = await sendWithProvider(config, options);
    if (result.success) {
      logger.info(`[email-sender] Email enviado vía ${result.provider} a ${normalizeRecipients(options.to).join(', ')}`);
      return result;
    }
    logger.warn(`[email-sender] Falló ${config.provider}: ${result.error}. Intentando fallback...`);
  }

  return { success: false, error: 'Todas las configuraciones de email fallaron. Revisá logs.' };
}

// Backward compatibility: legacy testEmailProvider accepts old EmailProvider shape or new EmailConfig.
export async function testEmailProvider(provider: any, to: string): Promise<EmailSenderResult> {
  const config: EmailConfig = {
    id: provider.id ?? 0,
    name: provider.name ?? 'Test',
    provider: provider.provider,
    api_key_encrypted: provider.api_key_encrypted ?? provider.api_key ?? '',
    endpoint: provider.endpoint ?? null,
    from_name: provider.from_name ?? provider.fromName ?? '',
    from_email: provider.from_email ?? provider.fromAddress ?? '',
    is_default: provider.is_default ?? provider.isDefault ?? 0,
    enabled: provider.enabled ?? provider.is_active ?? 1,
    test_sent_at: provider.test_sent_at ?? null,
    created_at: provider.created_at ?? '',
    updated_at: provider.updated_at ?? '',
  };
  return sendTestEmail(config, to);
}
