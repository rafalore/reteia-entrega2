import {
  createNarrativeReport,
  getNarrativeReport,
  listNarrativeReports,
  markNarrativeReportSent,
  getEmailSubscriptionsForEvent,
  getPromptByName,
  type NarrativeReport,
} from '../db';
import { getNetworkPerformance, getSuccessfulPublications } from '../social-intel/engine';
import { generateContent, buildSystemPrompt } from '../llm';
import { sendEmail } from '../email-sender';
import { getEffectiveBrand } from '../brand';
import { buildEmailTemplate } from '../email-templates';

const DEFAULT_NARRATIVE_PROMPT = `Sos el Narrative Reporter de la marca.

Escribí un informe narrativo en español neutro sobre el rendimiento de contenido en redes sociales durante un período.

Estructura:
1. Resumen ejecutivo (2-3 oraciones).
2. Qué funcionó y por qué.
3. Qué no funcionó y por qué.
4. Comparativa entre canales.
5. Recomendaciones concretas para el próximo período.

Usá Markdown. No inventes datos; basate en las métricas proporcionadas.`;

export async function generateNarrativeReport(period = 'weekly'): Promise<NarrativeReport> {
  const days = period === 'weekly' ? 7 : 1;
  const networkPerformance = getNetworkPerformance(days);
  const successfulPublications = getSuccessfulPublications(days);

  const domainPrompt = getPromptByName('narrative_reporter')?.content || DEFAULT_NARRATIVE_PROMPT;
  const system = buildSystemPrompt(domainPrompt);

  const metrics = {
    period,
    days,
    network_performance: networkPerformance,
    successful_publications: successfulPublications,
  };

  const userPrompt = `Generá un informe narrativo en español neutro sobre el rendimiento de contenido en redes sociales del último ${days} día(s).

Período: ${period}

Métricas:
${JSON.stringify(metrics, null, 2)}

Usá Markdown. No inventes datos.`;

  const result = await generateContent({ prompt: userPrompt, system });
  const content = result.success ? result.text : `Error generando informe: ${result.error || 'desconocido'}`;

  const lines = content.split('\n');
  const summary = lines.slice(0, 2).join('\n').trim() || content.slice(0, 200);

  const today = new Date().toISOString().split('T')[0];
  const title = `Informe narrativo - ${period} - ${today}`;

  return createNarrativeReport({
    period,
    title,
    summary,
    content,
    metrics,
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function markdownToHtml(md: string): string {
  let html = escapeHtml(md);
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
  html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');
  html = html.replace(/^- (.*$)/gim, '<li>$1</li>');
  html = html.replace(/\n/g, '<br>\n');
  return `<div style="font-family:sans-serif;line-height:1.5;">${html}</div>`;
}

export async function sendNarrativeReportByEmail(
  reportId: number
): Promise<{ sent: number; errors: string[] }> {
  const report = getNarrativeReport(reportId);
  if (!report) {
    throw new Error(`Reporte narrativo no encontrado: ${reportId}`);
  }

  const event = report.period === 'daily' ? 'daily_digest' : 'weekly_report';
  const subscriptions = getEmailSubscriptionsForEvent(event);

  const errors: string[] = [];
  if (!subscriptions.length) {
    markNarrativeReportSent(reportId);
    return { sent: 0, errors: [] };
  }

  const brand = getEffectiveBrand();
  const subject = report.title;
  const bodyHtml = markdownToHtml(report.content);
  const { html: htmlBody, text: textBody } = buildEmailTemplate({
    brand,
    subject,
    previewText: (report.summary || report.content).slice(0, 160),
    bodyHtml,
  });

  let sent = 0;
  for (const sub of subscriptions) {
    try {
      const result = await sendEmail({
        to: sub.email,
        subject,
        textBody,
        htmlBody,
      });
      if (result.success) {
        sent++;
      } else {
        errors.push(`${sub.email}: ${result.error || 'Error desconocido'}`);
      }
    } catch (err: any) {
      errors.push(`${sub.email}: ${err.message || 'Error desconocido'}`);
    }
  }

  markNarrativeReportSent(reportId);
  return { sent, errors };
}

export { listNarrativeReports };
