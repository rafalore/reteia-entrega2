/**
 * Content collections (Astro v6) para documentos legales AR/PY y blog.
 * - legal-ar / legal-py: archivos .md en src/content/legal-{ar,py}/
 * - blog: archivos .mdx en src/content/blog/, con frontmatter tipado.
 *   Cada post declara su `country` (ar | py | both) para filtrar el listado
 *   por sitio (PY no muestra los posts exclusivos de AR como Internet Dedicado).
 */
import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const legalAr = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/legal-ar' }),
});
const legalPy = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/legal-py' }),
});

const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string().max(180),
    slug: z.string().optional(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    author: z.string().default('Equipo Comway'),
    category: z.enum([
      'internet-dedicado',
      'obras-telco',
      'ia',
      'iot',
      'desarrollo-web',
    ]),
    tags: z.array(z.string()).default([]),
    heroImage: z.string().optional(),
    heroAlt: z.string().optional(),
    draft: z.boolean().default(false),
    /**
     * Filtra el post por sitio:
     *  - 'ar'   solo aparece en /ar/blog
     *  - 'py'   solo aparece en /py/blog
     *  - 'both' aparece en ambos
     * Por defecto 'both'. Los 5 posts de Internet Dedicado se marcan 'ar'.
     */
    country: z.enum(['ar', 'py', 'both']).default('both'),
    // Campos SEO editables desde el panel (Editor SEO, CW-174)
    seoTitle: z.string().optional(),
    canonicalUrl: z.string().optional(),
    ogImage: z.string().optional(),
    ogImageAlt: z.string().optional(),
    noIndex: z.boolean().optional(),
    sources: z
      .array(
        z.object({
          title: z.string(),
          url: z.string().url(),
        }),
      )
      .default([]),
  }),
});

export const collections = {
  'legal-ar': legalAr,
  'legal-py': legalPy,
  blog,
};
