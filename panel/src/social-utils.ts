import { logger } from './logger';

export interface SocialPostResult {
  success: boolean;
  id?: string;
  url?: string;
  error?: string;
}

/**
 * Interpreta un error de API de red social incluyendo rate limits (HTTP 429)
 * y errores comunes de autenticación/autorización.
 */
export function interpretSocialApiError(
  network: string,
  status: number,
  message: string,
  retryAfter?: string | null
): string {
  if (status === 429) {
    return `Rate limit de ${network}${retryAfter ? ` (reintentar en ${retryAfter}s)` : ''}`;
  }
  if (status === 401) {
    return `${network}: token inválido o vencido${message ? ` — ${message}` : ''}`;
  }
  if (status === 403) {
    return `${network}: permisos insuficientes${message ? ` — ${message}` : ''}`;
  }
  if (status >= 500) {
    return `${network}: error del servidor (${status})${message ? ` — ${message}` : ''}`;
  }
  return `${network}: ${message || `HTTP ${status}`}`;
}

/**
 * Lee el cuerpo de una respuesta HTTP fallida y devuelve un mensaje estandarizado.
 */
export async function formatSocialApiError(
  network: string,
  response: Response
): Promise<string> {
  const body = await response.text().catch(() => '');
  let message = body;
  try {
    const parsed = JSON.parse(body);
    message =
      parsed.error?.message ||
      parsed.message ||
      parsed.error_description ||
      parsed.error ||
      body;
  } catch {
    // usar body crudo
  }
  logger.warn(`[${network}] HTTP ${response.status}: ${body}`);
  return interpretSocialApiError(network, response.status, message, response.headers.get('retry-after'));
}

/**
 * Pequeño helper para reintentar una función ante rate limits (429) con
 * backoff exponencial. Útil para operaciones de publicación idempotentes.
 */
export async function withRateLimitRetry<T>(
  fn: () => Promise<T>,
  { maxRetries = 2, baseDelayMs = 1000 }: { maxRetries?: number; baseDelayMs?: number } = {}
): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const isRateLimit =
        err?.status === 429 ||
        err?.message?.toLowerCase().includes('rate limit') ||
        err?.message?.includes('429');
      if (!isRateLimit || attempt === maxRetries) throw err;
      const delay = baseDelayMs * 2 ** attempt;
      logger.warn(`[social-utils] Rate limit detectado, reintento ${attempt + 1}/${maxRetries} en ${delay}ms`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw lastError;
}
