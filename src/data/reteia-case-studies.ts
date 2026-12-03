/**
 * Reteia case studies / testimonials — draft content (CW-17)
 *
 * Single source of truth for the testimonial cards rendered on the Reteia
 * landing (ES: /reteia, EN: /reteia/en) when the panel API returns no
 * featured case studies (panel down during static build, or no real
 * testimonials collected yet).
 *
 * HOW TO EDIT / ADD A TESTIMONIAL
 * --------------------------------
 * 1. Duplicate one entry below and change the fields.
 * 2. Set `draft: false` (or delete the entry and add the real one via the
 *    panel: Marketing → Casos de éxito, mark it "Destacado" — panel data
 *    always takes precedence over this file at build time).
 * 3. While `draft` is true the card shows an "Ejemplo" badge on the site.
 *
 * Fields:
 * - id:        stable unique slug (anchors / keys).
 * - draft:     true = placeholder content, renders an "Ejemplo" badge.
 * - company:   client company name (placeholder names until real ones arrive).
 * - industry:  rubro / industry (es + en).
 * - author:    person quoted.
 * - role:      job title (es + en).
 * - quote:     the testimonial (es + en). Spanish uses voseo like the landing.
 * - metric:    highlighted result, keep it short (es + en).
 * - logoUrl:   optional logo from /public (null shows an initial avatar).
 *
 * IMPORTANT (product positioning): Reteia is a generic multi-tenant product.
 * Do NOT add telco/ISP-specific testimonials here — use varied industries.
 */
export interface ReteiaTestimonialDraft {
  id: string;
  draft: boolean;
  company: string;
  industry: { es: string; en: string };
  author: string;
  role: { es: string; en: string };
  quote: { es: string; en: string };
  metric: { es: string; en: string };
  logoUrl: string | null;
}

export const reteiaTestimonialDrafts: ReteiaTestimonialDraft[] = [
  {
    id: 'agencia-norte',
    draft: true,
    company: 'Agencia Norte',
    industry: { es: 'Agencia de marketing', en: 'Marketing agency' },
    author: 'María González',
    role: { es: 'Directora de cuentas', en: 'Account director' },
    quote: {
      es: 'Pasamos de usar seis herramientas a una sola. Redujimos costos y el equipo publica el triple sin sumar horas.',
      en: 'We went from six tools to one. We cut costs and the team publishes three times as much without adding hours.',
    },
    metric: { es: '3x más contenido', en: '3x more content' },
    logoUrl: null,
  },
  {
    id: 'indumentaria-andina',
    draft: true,
    company: 'Indumentaria Andina',
    industry: { es: 'E-commerce de indumentaria', en: 'Apparel e-commerce' },
    author: 'Juan Paredes',
    role: { es: 'Responsable de marketing', en: 'Head of marketing' },
    quote: {
      es: 'La IA entiende la voz de nuestra marca mejor que cualquier freelancer que probamos. Aprobamos el contenido en minutos.',
      en: 'The AI understands our brand voice better than any freelancer we tried. We approve content in minutes.',
    },
    metric: { es: '−40% tiempo de producción', en: '−40% production time' },
    logoUrl: null,
  },
  {
    id: 'centro-odontologico-sur',
    draft: true,
    company: 'Centro Odontológico Sur',
    industry: { es: 'Salud / clínica odontológica', en: 'Healthcare / dental clinic' },
    author: 'Ana Ríos',
    role: { es: 'Gerente general', en: 'General manager' },
    quote: {
      es: 'Instalarlo en nuestro servidor nos dio la soberanía de datos que necesitábamos para trabajar con pacientes y obras sociales.',
      en: 'Installing it on our own server gave us the data sovereignty we needed to work with patients and health providers.',
    },
    metric: { es: '100% datos propios', en: '100% own data' },
    logoUrl: null,
  },
  {
    id: 'inmobiliaria-horizonte',
    draft: true,
    company: 'Inmobiliaria Horizonte',
    industry: { es: 'Real estate', en: 'Real estate' },
    author: 'Carla Méndez',
    role: { es: 'Coordinadora de comunicación', en: 'Communications coordinator' },
    quote: {
      es: 'Antes publicábamos cuando sobraba tiempo; ahora el calendario editorial se llena solo y cada propiedad sale con su pieza para cada red.',
      en: 'We used to post whenever we had spare time; now the editorial calendar fills itself and every listing gets its piece for each network.',
    },
    metric: { es: '5x más publicaciones', en: '5x more posts' },
    logoUrl: null,
  },
];
