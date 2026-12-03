/**
 * companies.ts
 * Datos legales y operativos de cada entidad de Comway por país.
 *
 * IMPORTANTE: Comway SRL (Argentina) y Comway Paraguay SA son sociedades
 * INDEPENDIENTES. No existe entre ellas relación corporativa formal (no hay
 * holding, no hay vínculo societario). Comparten marca y know-how por
 * acuerdo licenciado, pero cada una opera bajo su propio marco regulatorio,
 * fiscal y de protección de datos.
 *
 * Esta separación es deliberada para fines AFIP/SET y se refleja en:
 *  - Footer: nunca menciona la otra entidad (salvo el disclaimer breve).
 *  - Schema.org: cada Organization es independiente, sin parentOrganization
 *    ni subOrganization cruzando.
 *  - Términos y Condiciones: cada T&C aplica solo a clientes de la sociedad
 *    correspondiente.
 */

export type CountryCode = 'ar' | 'py';

export const isPY = (c: CountryCode | null | undefined): boolean => c === 'py';
export const isAR = (c: CountryCode | null | undefined): boolean => c === 'ar';

/**
 * Fecha de fundación de Comway (10 de enero de 2004).
 * `yearsInBusiness()` calcula años cumplidos al momento del build.
 */
export const COMWAY_FOUNDING_DATE = '2004-01-10';
export function yearsInBusiness(at: Date = new Date()): number {
  const founded = new Date(COMWAY_FOUNDING_DATE);
  const fullYear = at.getFullYear() - founded.getFullYear();
  const beforeAnniversary =
    at.getMonth() < founded.getMonth() ||
    (at.getMonth() === founded.getMonth() && at.getDate() < founded.getDate());
  return beforeAnniversary ? fullYear - 1 : fullYear;
}

export interface CompanyData {
  countryCode: CountryCode;
  countryName: string;
  countryFlag: string;
  legalName: string;
  taxId: { type: 'CUIT' | 'RUC'; number: string };
  /** Patente comercial (Paraguay). Opcional para AR. */
  patente?: string;
  address: string;
  email: string;
  /** Línea de SOPORTE / postventa (llamadas). */
  phone: string;
  /** WhatsApp de SOPORTE / postventa. */
  whatsapp: string;
  /** Línea de VENTAS / cotizaciones (llamadas). */
  salesPhone: string;
  /** WhatsApp de VENTAS / cotizaciones. */
  salesWhatsapp: string;
  regulator: string;
  licenseId: string;
  dataProtectionAuthority: string;
  dataProtectionId: string;
  legalLinks: readonly string[];
  /** Disclaimer fiscal que se muestra al pie del footer del país. */
  fiscalDisclaimer: string;
  /** Locale para hreflang y formatos. */
  locale: string;
  currency: string;
  /** Otra entidad existe pero NO se afirma relación corporativa. */
  siblingNote: string;
}

export const COMPANIES: Record<CountryCode, CompanyData> = {
  ar: {
    countryCode: 'ar',
    countryName: 'Argentina',
    countryFlag: '🇦🇷',
    legalName: 'Comway SRL',
    taxId: { type: 'CUIT', number: '30-71227020-5' },
    address: 'Av. de los Incas 04, Bº Grand Bourg, Salta, Argentina',
    email: 'info@comway.com.ar',
    phone: '+54 9 387 605 0860',
    whatsapp: '5493876050860',
    // Ventas: misma línea en AR y PY mientras Comway PY define su canal local
    // (mismo criterio que phone/whatsapp arriba).
    salesPhone: '+54 9 3874 76-6788',
    salesWhatsapp: '5493874766788',
    regulator: 'ENACOM',
    licenseId: '52-E/2017',
    // Comway SRL no afirma inscripción ante el Registro Nacional de Bases
    // de Datos de la AAIP. La cláusula de protección de datos (Ley 25.326)
    // se mantiene en la Política de Privacidad y el Contrato; aquí no se
    // renderiza ningún número porque no hay registro vigente que mostrar.
    dataProtectionAuthority: '',
    dataProtectionId: '',
    legalLinks: [
      '/ar/legal/terminos',
      '/ar/legal/privacidad',
      '/ar/legal/cookies',
      '/ar/legal/contrato',
      '/ar/legal/aviso-legal',
      '/ar/legal/baja',
      '/ar/legal/reclamos',
      '/ar/legal/sla',
      '/ar/legal/aup',
    ],
    fiscalDisclaimer:
      'Sitio creado y operado por Comway SRL (Argentina).',
    locale: 'es-AR',
    currency: 'ARS',
    siblingNote: '',
  },
  py: {
    countryCode: 'py',
    countryName: 'Paraguay',
    countryFlag: '🇵🇾',
    legalName: 'Comway Paraguay S.A.',
    taxId: { type: 'RUC', number: '80129634-0' },
    patente: '0138484',
    address: 'Ruta Transchaco 1753 km. 11,5, Asunción, Paraguay',
    // Email PY independiente. Comway Paraguay SA tiene su propio buzón.
    email: 'info.py@comway.com.ar',
    // Teléfono temporal: mismo de AR mientras Comway PY define su propio
    // canal local. Cuando haya número PY se reemplaza.
    phone: '+54 9 387 605 0860',
    whatsapp: '5493876050860',
    // Ventas: misma línea en AR y PY mientras Comway PY define su canal local
    // (mismo criterio que phone/whatsapp arriba).
    salesPhone: '+54 9 3874 76-6788',
    salesWhatsapp: '5493874766788',
    // Comway Paraguay SA NO tiene licencia ISP/CONATEL. NO se ofrecen
    // servicios de Internet/ISP en el sitio PY. Foco: obras telco, IA, IoT.
    regulator: 'Paraguay',
    licenseId: 'Patente 0138484',
    dataProtectionAuthority: '',
    dataProtectionId: '',
    // PY: no tiene contrato/SLA publicado (no vende internet → sin SLA).
    legalLinks: [
      '/py/legal/terminos',
      '/py/legal/privacidad',
      '/py/legal/cookies',
      '/py/legal/aviso-legal',
      '/py/legal/baja',
      '/py/legal/reclamos',
      '/py/legal/aup',
    ],
    fiscalDisclaimer:
      'Sitio creado y operado por Comway Paraguay S.A.',
    locale: 'es-PY',
    currency: 'PYG',
    siblingNote: '',
  },
} as const;

/**
 * Detecta el país a partir del path de la URL (/ar/... o /py/...).
 * Devuelve null si la URL no está bajo un sub-path de país (ej. landing raíz).
 */
export function getCountryFromUrl(url: URL): CountryCode | null {
  const [, maybeCountry] = url.pathname.split('/');
  if (maybeCountry === 'ar' || maybeCountry === 'py') return maybeCountry;
  return null;
}

/**
 * Igual que getCountryFromUrl pero con default. Útil cuando un componente
 * exige un país (ej. footer dentro de un layout país).
 */
export function getCountryFromUrlOrDefault(
  url: URL,
  fallback: CountryCode = 'ar',
): CountryCode {
  return getCountryFromUrl(url) ?? fallback;
}
