import { COMPANIES, type CountryCode } from './companies';

/**
 * Construye una URL wa.me apuntando al WhatsApp del país, con texto pre-poblado.
 * Centralizar el encoding evita los `%20`/`%2C` hardcoded esparcidos por el sitio.
 */
export function waUrl(country: CountryCode | null | undefined, message?: string): string {
  const c = country ?? 'ar';
  const num = COMPANIES[c].whatsapp;
  return message
    ? `https://wa.me/${num}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${num}`;
}

/**
 * URL wa.me de VENTAS (cotizaciones / consultas comerciales). Soporte y
 * postventa siguen usando `waUrl` (company.whatsapp).
 */
export function waSalesUrl(country: CountryCode | null | undefined, message?: string): string {
  const c = country ?? 'ar';
  const num = COMPANIES[c].salesWhatsapp;
  return message
    ? `https://wa.me/${num}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${num}`;
}
