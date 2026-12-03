import type { BrandSettings } from './brand';

export interface EmailTemplateOptions {
  brand: BrandSettings;
  subject: string;
  previewText?: string;
  bodyHtml: string;
  footerHtml?: string;
  actionUrl?: string;
  actionText?: string;
}

export interface EmailTemplateResult {
  html: string;
  text: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function logoUrlFromBrand(brand: BrandSettings, panelUrl: string): string {
  const raw = brand.logo_path?.trim();
  if (!raw) return '';

  // Normalize public/ prefix to the public static route /static/.
  const normalized = raw.replace(/^public\//, '/static/');
  if (normalized.startsWith('http://') || normalized.startsWith('https://')) {
    return normalized;
  }
  if (normalized.startsWith('/')) {
    const base = panelUrl.replace(/\/$/, '');
    return `${base}${normalized}`;
  }
  return normalized;
}

function fallback(value: string | undefined, fallbackValue: string): string {
  return (value && value.trim().length > 0) ? value.trim() : fallbackValue;
}

function actionButtonHtml(
  actionUrl: string | undefined,
  actionText: string | undefined,
  accentColor: string,
  primaryColor: string
): string {
  if (!actionUrl || !actionText) return '';
  return `
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 24px 0;">
      <tr>
        <td style="border-radius: 6px; background-color: ${escapeHtml(accentColor)}; text-align: center;">
          <a href="${escapeHtml(actionUrl)}" style="display: inline-block; padding: 14px 28px; color: ${escapeHtml(primaryColor)}; text-decoration: none; font-weight: bold; font-family: Arial, Helvetica, sans-serif; font-size: 16px; border-radius: 6px;">${escapeHtml(actionText)}</a>
        </td>
      </tr>
    </table>
  `;
}

export function buildEmailTemplate(opts: EmailTemplateOptions): EmailTemplateResult {
  const brand = opts.brand;
  const subject = opts.subject;
  const previewText = opts.previewText || subject;
  const bodyHtml = opts.bodyHtml || '';
  const footerHtml = opts.footerHtml || '';
  const panelUrl = brand.website_url?.trim() || 'https://localhost:4322';

  const companyName = fallback(brand.company_name, 'Mi Empresa');
  const slogan = fallback(brand.slogan, '');
  const panelTitle = fallback(brand.panel_title, companyName);
  const emailFromName = fallback(brand.email_from_name, panelTitle);
  const companyData = fallback(brand.company_data, '');
  const primaryColor = fallback(brand.primary_color, '#00081A');
  const secondaryColor = fallback(brand.secondary_color, '#00152B');
  const accentColor = fallback(brand.accent_color, '#00f0ff');
  const textColor = fallback(brand.text_color, '#f8fafc');
  const mutedColor = fallback(brand.muted_color, '#94a3b8');
  const logoUrl = logoUrlFromBrand(brand, panelUrl);

  const logoHtml = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(companyName)}" style="max-height: 48px; max-width: 180px; display: block; border: 0;">`
    : `<span style="font-size: 20px; font-weight: bold; color: ${escapeHtml(textColor)}; font-family: Arial, Helvetica, sans-serif;">${escapeHtml(companyName)}</span>`;

  const actionHtml = actionButtonHtml(opts.actionUrl, opts.actionText, accentColor, primaryColor);

  const defaultFooter = companyData
    ? `${escapeHtml(companyData)}<br>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${escapeHtml(subject)}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
</head>
<body style="margin: 0; padding: 0; background-color: #f4f4f5;">
  <div style="display: none; max-height: 0; overflow: hidden; mso-hide: all;">${escapeHtml(previewText)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f4f4f5;">
    <tr>
      <td align="center" style="padding: 20px 10px;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; width: 100%; border-collapse: collapse; border-radius: 12px; overflow: hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color: ${escapeHtml(primaryColor)}; padding: 24px; border-bottom: 2px solid ${escapeHtml(accentColor)};">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td valign="middle" style="font-family: Arial, Helvetica, sans-serif;">
                    ${logoHtml}
                  </td>
                  <td valign="middle" align="right" style="font-family: Arial, Helvetica, sans-serif; color: ${escapeHtml(textColor)};">
                    <div style="font-size: 16px; font-weight: bold; line-height: 1.3;">${escapeHtml(companyName)}</div>
                    ${slogan ? `<div style="font-size: 12px; color: ${escapeHtml(mutedColor)}; line-height: 1.3; margin-top: 4px;">${escapeHtml(slogan)}</div>` : ''}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="background-color: #ffffff; padding: 32px 28px; color: #1f2937; font-family: Arial, Helvetica, sans-serif; font-size: 16px; line-height: 1.6;">
              ${bodyHtml}
              ${actionHtml}
            </td>
          </tr>
          ${footerHtml ? `
          <!-- Custom footer -->
          <tr>
            <td style="background-color: #ffffff; padding: 0 28px 24px; color: #4b5563; font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.5;">
              ${footerHtml}
            </td>
          </tr>` : ''}
          <!-- Footer -->
          <tr>
            <td style="background-color: ${escapeHtml(secondaryColor)}; padding: 20px; color: ${escapeHtml(mutedColor)}; font-family: Arial, Helvetica, sans-serif; font-size: 12px; line-height: 1.5; text-align: center;">
              ${defaultFooter}
              <a href="${escapeHtml(panelUrl)}" style="color: ${escapeHtml(accentColor)}; text-decoration: none;">${escapeHtml(panelTitle)}</a>
              <br><br>
              <span style="color: ${escapeHtml(mutedColor)};">Si no querés recibir más emails, contactá al administrador de tu cuenta.</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const plainTextLines = [
    `${companyName}${slogan ? ` — ${slogan}` : ''}`,
    '================================',
    '',
    subject,
    '',
    htmlToText(bodyHtml),
  ];

  if (opts.actionUrl && opts.actionText) {
    plainTextLines.push('', `${opts.actionText}: ${opts.actionUrl}`);
  }

  plainTextLines.push(
    '',
    '---',
    companyData || '',
    panelUrl,
    '',
    'Si no querés recibir más emails, contactá al administrador de tu cuenta.'
  );

  const text = plainTextLines.filter((line) => line !== undefined).join('\n');

  return { html, text };
}

export function clientApprovalEmail(
  draft: { id: number; title: string; content: string },
  decision: 'approved' | 'feedback',
  comment: string | null,
  brand: BrandSettings,
  reviewUrl: string
): EmailTemplateResult {
  const decisionLabel = decision === 'approved' ? 'Aprobado por el cliente' : 'Cambios solicitados por el cliente';
  const previewText = decision === 'approved'
    ? `El cliente aprobó "${draft.title}".`
    : `El cliente solicitó cambios en "${draft.title}".`;

  const bodyHtml = `
    <h2 style="margin-top: 0; color: #1f2937;">${escapeHtml(decisionLabel)}</h2>
    <p style="color: #4b5563;">El cliente revisó el borrador <strong>#${draft.id}</strong>:
      <em>${escapeHtml(draft.title)}</em>.</p>
    ${comment ? `
      <div style="background: #f3f4f6; border-left: 4px solid #6366f1; padding: 14px 18px; margin: 16px 0; border-radius: 6px;">
        <p style="margin: 0 0 6px; font-weight: 600; color: #1f2937;">Comentario del cliente</p>
        <p style="margin: 0; color: #374151; white-space: pre-wrap;">${escapeHtml(comment)}</p>
      </div>
    ` : ''}
    <p style="color: #4b5563;">Podés ver el borrador y gestionar los cambios desde el panel.</p>
  `;

  return buildEmailTemplate({
    brand,
    subject: `${decisionLabel}: ${draft.title}`,
    previewText,
    bodyHtml,
    actionUrl: reviewUrl,
    actionText: 'Ver borrador en el panel',
  });
}
