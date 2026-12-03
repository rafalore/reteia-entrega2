/**
 * product-schema.ts — Schema.org SoftwareApplication JSON-LD for the two
 * Comway products, built ONLY from real, published site data.
 *
 * CW-148 rule: no AggregateRating / Review unless backed by verifiable
 * real customer data. There is none published today, so these schemas
 * ship without ratings. When signed, real testimonials exist, add a
 * `aggregateRating` block here (single source of truth for all pages).
 *
 * Used by:
 *   - /reteia, /reteia/en, /veneia, /veneia/en (via layout `productSchema` prop)
 *   - /ar/productos/*, /py/productos/* (via CountryLayout `productSchema` prop)
 */

const SITE = 'https://comway.com.ar';

export interface SoftwareApplicationSchema {
  '@context': 'https://schema.org';
  '@type': 'SoftwareApplication';
  name: string;
  url: string;
  description: string;
  applicationCategory: string;
  operatingSystem: string;
  browserRequirements: string;
  brand: { '@type': 'Organization'; name: string; url: string };
  provider: { '@type': 'Organization'; name: string; url: string };
  offers: { '@type': 'Offer'; price: number; priceCurrency: string; description: string };
}

function base(name: string, path: string, description: string): SoftwareApplicationSchema {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name,
    url: `${SITE}${path}`,
    description,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Any (web)',
    browserRequirements: 'Requires JavaScript. Modern evergreen browser.',
    brand: { '@type': 'Organization', name: 'Comway', url: SITE },
    provider: { '@type': 'Organization', name: 'Comway SRL', url: SITE },
    // Free demo request — the landing CTA is "Reservar demo" / "Pedir demo".
    offers: {
      '@type': 'Offer',
      price: 0,
      priceCurrency: 'ARS',
      description: 'Demostración gratuita a pedido',
    },
  };
}

/** Reteia — AI social media management platform (landing /reteia). */
export function reteiaSoftwareApplication(): SoftwareApplicationSchema {
  return base(
    'Reteia',
    '/reteia/',
    'Plataforma de IA para gestión de redes sociales con agentes que crean contenido con aprobación humana, generación de texto, imágenes, video y audio, calendario editorial, analytics y conectores. Disponible self-hosted, en nube o SaaS.',
  );
}

/** Veneia — omnichannel AI customer-care assistant (landing /veneia). */
export function veneiaSoftwareApplication(): SoftwareApplicationSchema {
  return base(
    'Veneia',
    '/veneia/',
    'Asistente de IA omnicanal para atención al cliente: responde donde escriben los clientes, 24/7, con el conocimiento de la empresa y carga cada interesado en el CRM sin duplicados.',
  );
}
