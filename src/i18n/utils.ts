import { ui, defaultLang, showDefaultLang, type Lang, type UIKey } from './ui';

export function getLangFromUrl(url: URL): Lang {
  const segments = url.pathname.split('/').filter(Boolean);
  // Si la URL es /ar/<lang>/... o /py/<lang>/..., el idioma está en posición 1.
  if ((segments[0] === 'ar' || segments[0] === 'py') && segments[1] && segments[1] in ui) {
    return segments[1] as Lang;
  }
  // Si es /<lang>/... (sin país), idioma en posición 0.
  if (segments[0] && segments[0] in ui) {
    return segments[0] as Lang;
  }
  return defaultLang;
}

/**
 * Detecta el código país del path: /ar/... → 'ar', /py/... → 'py', otro → null.
 * Helper exportado para componentes que necesitan saber si están en un sub-sitio.
 */
export function getCountryFromPath(url: URL): 'ar' | 'py' | null {
  const [, maybe] = url.pathname.split('/');
  if (maybe === 'ar' || maybe === 'py') return maybe;
  return null;
}

export function useTranslations(lang: Lang) {
  return function t(key: UIKey): string {
    return (ui[lang] as Record<string, string>)[key] ?? (ui[defaultLang] as Record<string, string>)[key] ?? key;
  };
}

/**
 * Build a localized path. ES (default) goes to root if showDefaultLang=false.
 * useTranslatedPath('en')('/contacto') -> '/en/contacto'
 * useTranslatedPath('es')('/contacto') -> '/contacto'
 */
export function useTranslatedPath(lang: Lang) {
  return function translatePath(path: string): string {
    const clean = path.startsWith('/') ? path : `/${path}`;
    if (!showDefaultLang && lang === defaultLang) return clean;
    return `/${lang}${clean}`;
  };
}

/**
 * Build a country-aware translated path.
 *   country='ar' lang='es' '/contacto' -> '/ar/contacto'
 *   country='ar' lang='en' '/contact'  -> '/ar/en/contact'
 *   country=null lang='es' '/contacto' -> '/contacto'  (fallback raíz)
 *
 * Usar en componentes que se renderizan dentro de páginas /ar/* o /py/*.
 */
export function useCountryTranslatedPath(country: 'ar' | 'py' | null, lang: Lang) {
  return function translatePath(path: string): string {
    const clean = path.startsWith('/') ? path : `/${path}`;
    let prefix = '';
    if (country) prefix += `/${country}`;
    if (!(showDefaultLang === false && lang === defaultLang)) {
      // Si !showDefaultLang y lang===defaultLang -> sin prefijo idioma
      // En la rama opuesta sí se agrega.
      if (!(lang === defaultLang && !showDefaultLang)) prefix += `/${lang}`;
    }
    if (prefix === '') return clean;
    return `${prefix}${clean}`;
  };
}

/**
 * Map a path to its equivalent in another locale, preserving the route.
 * Used by the language switcher.
 */
export const ES_ONLY_PATHS = new Set([
  '/ia',
  '/productos/reteia',
  '/productos/veneia',
  '/baja',
  '/blog',
  // CW-152: las 8 landings Salta tienen versión EN (/ar/en/...); solo Jujuy queda ES-only.
  '/internet-dedicado-jujuy',
  // Landings corporativas y press kit sin versión EN/PT/ZH: el switcher cae
  // al home del idioma destino en vez de generar /en|pt|zh/... rotos (404).
  '/camaras-seguridad',
  '/internet-dedicado',
  '/iot-domotica',
  '/redes-empresariales',
  '/press-kit',
]);

export function isEsOnlyPath(route: string): boolean {
  if (ES_ONLY_PATHS.has(route)) return true;
  if (route.startsWith('/legal/')) return true;
  if (route.startsWith('/blog/')) return true;
  return false;
}

// CW-152-PY: landings EN de Paraguay sin espejo ES en /py (ver
// SeoHead.astro / PY branch en getLocalizedUrl).
export const PY_EN_ONLY_ROUTES = new Set([
  '/fiber-optic',
  '/enterprise-wifi',
  '/business-networks',
  '/industrial-iot',
  '/security-cameras',
  '/smart-building',
]);

export function getLocalizedUrl(currentUrl: URL, targetLang: Lang): string {
  const segments = currentUrl.pathname.split('/').filter(Boolean);
  let countryPrefix = '';
  if (segments[0] === 'ar' || segments[0] === 'py') {
    countryPrefix = '/' + segments.shift();
  }
  // Drop current locale prefix if present
  if (segments.length && segments[0] in ui) {
    segments.shift();
  }
  const route = '/' + segments.join('/');
  // Páginas que existen solo en ES: el switcher manda al home del idioma destino.
  if (isEsOnlyPath(route)) {
    const langPrefix = targetLang === defaultLang && !showDefaultLang ? '' : `/${targetLang}`;
    return `${countryPrefix}${langPrefix}` || '/';
  }

  // CW-152-PY: landings EN-only de Paraguay (sin espejo ES en /py): el
  // switcher manda al home del idioma destino, igual que zh/pt arriba.
  if (countryPrefix === '/py' && PY_EN_ONLY_ROUTES.has(route)) {
    const langPrefix = targetLang === defaultLang && !showDefaultLang ? '' : `/${targetLang}`;
    return `${countryPrefix}${langPrefix}` || '/';
  }

  // CW-152-PY: el espejo ES en PY de business-automation es
  // automatizacion-asuncion (la entrada global de ROUTE_MAP apunta a la
  // landing de Salta, AR, inexistente bajo /py).
  if (countryPrefix === '/py' && route === '/business-automation' && targetLang === 'es') {
    return `${countryPrefix}/automatizacion-asuncion`;
  }
  // Localized route name mapping (contacto<->contact, etc.)
  const translated = mapRouteToLocale(route, targetLang);
  let langPrefix = '';
  if (!(targetLang === defaultLang && !showDefaultLang)) {
    langPrefix = `/${targetLang}`;
  }
  const out = `${countryPrefix}${langPrefix}${translated || ''}`;
  return out === '' ? (countryPrefix || '/') : out;
}

/**
 * ROUTE_MAP — equivalencias de rutas entre idiomas para el switcher.
 * Cubre todas las páginas migradas desde el sitio actual:
 * home / contacto / nosotros / servicios{empresas,hogar} / blog / gracias
 * + 3 legales (cookies, privacidad, términos).
 */
const ROUTE_MAP: Record<string, Partial<Record<Lang, string>>> = {
  '/contacto':  { es: '/contacto',  en: '/contact',   zh: '/contacto', pt: '/contato' },
  '/contact':   { es: '/contacto',  en: '/contact',   zh: '/contacto', pt: '/contato' },
  '/contato':   { es: '/contacto',  en: '/contact',   zh: '/contacto', pt: '/contato' },

  '/nosotros':  { es: '/nosotros',  en: '/about',     zh: '/about',    pt: '/sobre' },
  '/about':     { es: '/nosotros',  en: '/about',     zh: '/about',    pt: '/sobre' },
  '/sobre':     { es: '/nosotros',  en: '/about',     zh: '/about',    pt: '/sobre' },

  '/servicios/empresas':  { es: '/servicios/empresas',  en: '/services/business', zh: '/services/business', pt: '/servicos/empresas' },
  '/services/business':   { es: '/servicios/empresas',  en: '/services/business', zh: '/services/business', pt: '/servicos/empresas' },
  '/servicos/empresas':   { es: '/servicios/empresas',  en: '/services/business', zh: '/services/business', pt: '/servicos/empresas' },

  '/servicios/hogar':     { es: '/servicios/hogar',     en: '/services/home',     zh: '/services/home',     pt: '/servicos/residencial' },
  '/services/home':       { es: '/servicios/hogar',     en: '/services/home',     zh: '/services/home',     pt: '/servicos/residencial' },
  '/servicos/residencial':{ es: '/servicios/hogar',     en: '/services/home',     zh: '/services/home',     pt: '/servicos/residencial' },

  '/servicios/telco':     { es: '/servicios/telco',     en: '/services/telco',    zh: '/services/telco',    pt: '/servicos/telco' },
  '/services/telco':      { es: '/servicios/telco',     en: '/services/telco',    zh: '/services/telco',    pt: '/servicos/telco' },
  '/servicos/telco':      { es: '/servicios/telco',     en: '/services/telco',    zh: '/services/telco',    pt: '/servicos/telco' },

  '/blog':      { es: '/blog',      en: '/blog',      zh: '/blog',     pt: '/blog' },

  '/casos-de-exito':  { es: '/casos-de-exito',  en: '/case-studies', zh: '/case-studies', pt: '/casos-de-sucesso' },
  '/case-studies':    { es: '/casos-de-exito',  en: '/case-studies', zh: '/case-studies', pt: '/casos-de-sucesso' },
  '/casos-de-sucesso':{ es: '/casos-de-exito',  en: '/case-studies', zh: '/case-studies', pt: '/casos-de-sucesso' },

  '/gracias':   { es: '/gracias',   en: '/thanks',    zh: '/thanks',   pt: '/obrigado' },
  '/thanks':    { es: '/gracias',   en: '/thanks',    zh: '/thanks',   pt: '/obrigado' },
  '/obrigado':  { es: '/gracias',   en: '/thanks',    zh: '/thanks',   pt: '/obrigado' },

  '/cookies':     { es: '/cookies',     en: '/cookies',  zh: '/cookies',  pt: '/cookies' },
  '/privacidad':  { es: '/privacidad',  en: '/privacy',  zh: '/privacy',  pt: '/privacidade' },
  '/privacy':     { es: '/privacidad',  en: '/privacy',  zh: '/privacy',  pt: '/privacidade' },
  '/privacidade': { es: '/privacidad',  en: '/privacy',  zh: '/privacy',  pt: '/privacidade' },
  '/terminos':    { es: '/terminos',    en: '/terms',    zh: '/terms',    pt: '/termos' },
  '/terms':       { es: '/terminos',    en: '/terms',    zh: '/terms',    pt: '/termos' },
  '/termos':      { es: '/terminos',    en: '/terms',    zh: '/terms',    pt: '/termos' },

  // CW-152: landings Salta ES↔EN. zh/pt no tienen versión → caen al home del idioma.
  '/fibra-optica-salta':        { es: '/fibra-optica-salta',        en: '/fiber-optic',        zh: '/', pt: '/' },
  '/fiber-optic':               { es: '/fibra-optica-salta',        en: '/fiber-optic',        zh: '/', pt: '/' },
  '/redes-empresariales-salta': { es: '/redes-empresariales-salta', en: '/business-networks',  zh: '/', pt: '/' },
  '/business-networks':         { es: '/redes-empresariales-salta', en: '/business-networks',  zh: '/', pt: '/' },
  '/wifi-empresarial-salta':    { es: '/wifi-empresarial-salta',    en: '/enterprise-wifi',    zh: '/', pt: '/' },
  '/enterprise-wifi':           { es: '/wifi-empresarial-salta',    en: '/enterprise-wifi',    zh: '/', pt: '/' },
  '/iot-industrial-salta':      { es: '/iot-industrial-salta',      en: '/industrial-iot',     zh: '/', pt: '/' },
  '/industrial-iot':            { es: '/iot-industrial-salta',      en: '/industrial-iot',     zh: '/', pt: '/' },
  '/automatizacion-salta':      { es: '/automatizacion-salta',      en: '/business-automation', zh: '/', pt: '/' },
  '/business-automation':       { es: '/automatizacion-salta',      en: '/business-automation', zh: '/', pt: '/' },
  '/camaras-seguridad-salta':   { es: '/camaras-seguridad-salta',   en: '/security-cameras',   zh: '/', pt: '/' },
  '/security-cameras':          { es: '/camaras-seguridad-salta',   en: '/security-cameras',   zh: '/', pt: '/' },
  '/domotica-salta':            { es: '/domotica-salta',            en: '/smart-building',     zh: '/', pt: '/' },
  '/smart-building':            { es: '/domotica-salta',            en: '/smart-building',     zh: '/', pt: '/' },
  '/internet-dedicado-salta':   { es: '/internet-dedicado-salta',   en: '/dedicated-internet', zh: '/', pt: '/' },
  '/dedicated-internet':        { es: '/internet-dedicado-salta',   en: '/dedicated-internet', zh: '/', pt: '/' },

  // CW-152-PY: espejo ES de /py/en/business-automation (ruta única de PY,
  // sin conflicto con las entradas de Salta de arriba).
  '/automatizacion-asuncion':   { es: '/automatizacion-asuncion',   en: '/business-automation', zh: '/', pt: '/' },
};

function mapRouteToLocale(route: string, target: Lang): string {
  const trimmed = route.replace(/\/$/, '') || '/';
  if (trimmed === '/') return '';
  const entry = ROUTE_MAP[trimmed];
  if (entry && entry[target]) return entry[target] as string;
  return trimmed;
}
