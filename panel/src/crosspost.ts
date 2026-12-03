import { z } from 'zod';
import { generateContent, buildSystemPrompt } from './llm';
import {
  getAllLinkedInAccounts,
  getAllTwitterAccounts,
  getAllFacebookAccounts,
  getAllInstagramAccounts,
  getAllBlueskyAccounts,
  getAllTiktokAccounts,
  getAllPinterestAccounts,
  getAllGoogleBusinessAccounts,
  getAllYoutubeAccounts,
  getAllThreadsAccounts,
  getAllMastodonAccounts,
  listWebsites,
  type Draft,
} from './db';

export const CROSSPOST_NETWORKS = [
  'linkedin_personal',
  'linkedin_page',
  'linkedin_community',
  'twitter',
  'facebook_page',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'google_business',
  'youtube',
  'threads',
  'mastodon',
  'blog',
] as const;

export type CrosspostNetwork = (typeof CROSSPOST_NETWORKS)[number];

interface NetworkConfig {
  label: string;
  maxLength: number;
  minLength?: number;
  prompt: string;
}

const NETWORK_CONFIG: Record<CrosspostNetwork, NetworkConfig> = {
  linkedin_personal: {
    label: 'LinkedIn personal',
    minLength: 1000,
    maxLength: 1300,
    prompt: `Adaptá este contenido para un post de LinkedIn de perfil personal.
- Tono profesional, con opinión o insight propio.
- Extensión entre 1000 y 1300 caracteres.
- Incluí 3-5 hashtags relevantes al final.
- No uses metatexto ni frases como "Aquí tienes...".`,
  },
  linkedin_page: {
    label: 'LinkedIn página',
    minLength: 1000,
    maxLength: 1300,
    prompt: `Adaptá este contenido para un post de LinkedIn de página empresarial.
- Tono profesional, institucional y alineado con la marca.
- Extensión entre 1000 y 1300 caracteres.
- Incluí 3-5 hashtags relevantes al final.
- No uses metatexto ni frases como "Aquí tienes...".`,
  },
  linkedin_community: {
    label: 'LinkedIn community',
    minLength: 1000,
    maxLength: 1300,
    prompt: `Adaptá este contenido para publicar en una comunidad de LinkedIn.
- Tono profesional pero cercano, orientado a generar conversación.
- Extensión entre 1000 y 1300 caracteres.
- Incluí 3-5 hashtags relevantes al final.
- No uses metatexto ni frases como "Aquí tienes...".`,
  },
  twitter: {
    label: 'X / Twitter',
    maxLength: 280,
    prompt: `Adaptá este contenido para un post de X / Twitter.
- Máximo 280 caracteres.
- Tono directo, claro y con gancho.
- No uses metatexto.`,
  },
  facebook_page: {
    label: 'Facebook página',
    maxLength: 500,
    prompt: `Adaptá este contenido para una publicación en Facebook Page.
- Tono conversacional y amigable.
- Entre 200 y 500 caracteres.
- Incluí una pregunta o CTA sutil para fomentar comentarios.
- No uses metatexto.`,
  },
  instagram: {
    label: 'Instagram',
    maxLength: 2200,
    prompt: `Adaptá este contenido para una caption de Instagram.
- Usá emojis y un tono cercano y visual.
- Incluí hashtags relevantes al final.
- Máximo 2200 caracteres, idealmente conciso.
- No uses metatexto.`,
  },
  bluesky: {
    label: 'Bluesky',
    maxLength: 300,
    prompt: `Adaptá este contenido para Bluesky.
- Estilo similar a X pero sin límite estricto; preferí brevedad.
- Tono directo y conversacional.
- No uses metatexto.`,
  },
  tiktok: {
    label: 'TikTok',
    maxLength: 300,
    prompt: `Adaptá este contenido para una caption de TikTok.
- Orientado a video: breve, con gancho y hashtags.
- Máximo 300 caracteres.
- No uses metatexto.`,
  },
  pinterest: {
    label: 'Pinterest',
    maxLength: 500,
    prompt: `Adaptá este contenido para un Pin de Pinterest.
- Devolvé el resultado en este formato exacto:
Título: <título llamativo de hasta 100 caracteres>
Descripción: <descripción de hasta 500 caracteres con hashtags>
- No uses metatexto.`,
  },
  google_business: {
    label: 'Google Business',
    maxLength: 1500,
    prompt: `Adaptá este contenido para un post de actualización de Google Business Profile.
- Tono profesional y local, orientado a clientes que visitan el perfil.
- Extensión entre 200 y 1500 caracteres.
- Incluí un CTA suave (visitar, llamar, conocer más).
- No uses metatexto ni emojis excesivos.`,
  },
  youtube: {
    label: 'YouTube',
    maxLength: 5000,
    prompt: `Adaptá este contenido para un video de YouTube.
Devolvé el resultado en este formato exacto:
Título: <título llamativo de hasta 100 caracteres>
Descripción: <descripción de hasta 5000 caracteres con hashtags al final>
Tags: <lista de 5-10 tags separados por coma>
- No uses metatexto.`,
  },
  threads: {
    label: 'Threads',
    maxLength: 500,
    prompt: `Adaptá este contenido para un post de Threads.
- Tonos posibles: profesional, cercano o reflexivo según el tema.
- Entre 100 y 500 caracteres.
- Usá párrafos cortos, saltos de línea y 2-4 hashtags al final si aportan.
- No uses metatexto ni frases como "Aquí tienes...".`,
  },
  mastodon: {
    label: 'Mastodon',
    maxLength: 500,
    prompt: `Adaptá este contenido para un toot de Mastodon.
- Tono conversacional, respetuoso y sin algoritmo: evitá clickbait agresivo.
- Entre 100 y 500 caracteres.
- Usá párrafos cortos, saltos de línea y 2-4 hashtags al final si aportan.
- No uses metatexto ni frases como "Aquí tienes...".`,
  },
  blog: {
    label: 'Blog',
    maxLength: 0,
    prompt: `Reescribí este contenido como un artículo de blog completo en español.
- Formato Markdown limpio.
- Título como primer encabezado (#).
- Incluí párrafos, subtítulos y una conclusión.
- No inventes datos ni incluyas metatexto.`,
  },
};

export interface CrosspostDestination {
  channel: CrosspostNetwork;
  id: number;
  label: string;
}

export interface CrosspostDestinationGroup {
  channel: CrosspostNetwork;
  label: string;
  items: CrosspostDestination[];
}

export function listCrosspostDestinations(): CrosspostDestinationGroup[] {
  const groups: CrosspostDestinationGroup[] = [];

  const linkedinAccounts = getAllLinkedInAccounts().filter((a) => a.status === 'active');
  if (linkedinAccounts.length) {
    const personal = linkedinAccounts.filter((a) => a.account_type === 'personal');
    const pages = linkedinAccounts.filter((a) => a.account_type === 'page');
    const communities = linkedinAccounts.filter((a) => a.account_type === 'community');
    if (personal.length) {
      groups.push({
        channel: 'linkedin_personal',
        label: 'LinkedIn personal',
        items: personal.map((a) => ({ channel: 'linkedin_personal', id: a.id, label: a.name })),
      });
    }
    if (pages.length) {
      groups.push({
        channel: 'linkedin_page',
        label: 'LinkedIn página',
        items: pages.map((a) => ({ channel: 'linkedin_page', id: a.id, label: a.name })),
      });
    }
    if (communities.length) {
      groups.push({
        channel: 'linkedin_community',
        label: 'LinkedIn community',
        items: communities.map((a) => ({ channel: 'linkedin_community', id: a.id, label: a.name })),
      });
    }
  }

  const twitterAccounts = getAllTwitterAccounts().filter((a) => a.status === 'active');
  if (twitterAccounts.length) {
    groups.push({
      channel: 'twitter',
      label: 'X / Twitter',
      items: twitterAccounts.map((a) => ({ channel: 'twitter', id: a.id, label: `@${a.username || a.name}` })),
    });
  }

  const facebookAccounts = getAllFacebookAccounts().filter((a) => a.status === 'active');
  if (facebookAccounts.length) {
    groups.push({
      channel: 'facebook_page',
      label: 'Facebook página',
      items: facebookAccounts.map((a) => ({ channel: 'facebook_page', id: a.id, label: a.name })),
    });
  }

  const instagramAccounts = getAllInstagramAccounts().filter((a) => a.status === 'active');
  if (instagramAccounts.length) {
    groups.push({
      channel: 'instagram',
      label: 'Instagram',
      items: instagramAccounts.map((a) => ({ channel: 'instagram', id: a.id, label: a.name })),
    });
  }

  const blueskyAccounts = getAllBlueskyAccounts().filter((a) => a.status === 'active');
  if (blueskyAccounts.length) {
    groups.push({
      channel: 'bluesky',
      label: 'Bluesky',
      items: blueskyAccounts.map((a) => ({ channel: 'bluesky', id: a.id, label: a.handle })),
    });
  }

  const tiktokAccounts = getAllTiktokAccounts().filter((a) => a.status === 'active');
  if (tiktokAccounts.length) {
    groups.push({
      channel: 'tiktok',
      label: 'TikTok',
      items: tiktokAccounts.map((a) => ({ channel: 'tiktok', id: a.id, label: a.name })),
    });
  }

  const pinterestAccounts = getAllPinterestAccounts().filter((a) => a.status === 'active');
  if (pinterestAccounts.length) {
    groups.push({
      channel: 'pinterest',
      label: 'Pinterest',
      items: pinterestAccounts.map((a) => ({ channel: 'pinterest', id: a.id, label: a.name })),
    });
  }

  const googleBusinessAccounts = getAllGoogleBusinessAccounts().filter((a) => a.status === 'active');
  if (googleBusinessAccounts.length) {
    groups.push({
      channel: 'google_business',
      label: 'Google Business',
      items: googleBusinessAccounts.map((a) => ({ channel: 'google_business', id: a.id, label: a.name })),
    });
  }

  const youtubeAccounts = getAllYoutubeAccounts().filter((a) => a.status === 'active');
  if (youtubeAccounts.length) {
    groups.push({
      channel: 'youtube',
      label: 'YouTube',
      items: youtubeAccounts.map((a) => ({ channel: 'youtube', id: a.id, label: a.name })),
    });
  }

  const threadsAccounts = getAllThreadsAccounts().filter((a) => a.status === 'active');
  if (threadsAccounts.length) {
    groups.push({
      channel: 'threads',
      label: 'Threads',
      items: threadsAccounts.map((a) => ({ channel: 'threads', id: a.id, label: a.name })),
    });
  }

  const mastodonAccounts = getAllMastodonAccounts().filter((a) => a.status === 'active');
  if (mastodonAccounts.length) {
    groups.push({
      channel: 'mastodon',
      label: 'Mastodon',
      items: mastodonAccounts.map((a) => ({ channel: 'mastodon', id: a.id, label: a.name })),
    });
  }

  const websites = listWebsites(true);
  if (websites.length) {
    groups.push({
      channel: 'blog',
      label: 'Sitios web',
      items: websites.map((w) => ({ channel: 'blog', id: w.id, label: w.name })),
    });
  }

  return groups;
}

export interface CrosspostVariant {
  network: CrosspostNetwork;
  content: string;
  title?: string;
  tags?: string[];
  max_length: number;
  min_length?: number;
}

export async function generateCrosspostVariants(
  draft: Draft,
  networks: CrosspostNetwork[],
  websiteIds?: number[]
): Promise<CrosspostVariant[]> {
  const targets: CrosspostNetwork[] = [...networks];
  if (websiteIds && websiteIds.length > 0 && !targets.includes('blog')) {
    targets.push('blog');
  }

  const variants: CrosspostVariant[] = [];

  for (const network of targets) {
    const config = NETWORK_CONFIG[network];
    if (!config) continue;

    const system = buildSystemPrompt(config.prompt, {
      draft_title: draft.title,
      draft_keywords: draft.keywords || '',
      draft_target: draft.target || '',
    });

    const userPrompt = `Título del borrador: ${draft.title}\n\nContenido original:\n${draft.content}\n\nGenerá la versión adaptada para ${config.label}.`;

    let text = '';
    let title: string | undefined;
    try {
      const result = await generateContent({ prompt: userPrompt, system });
      text = result.success ? (result.text || '').trim() : '';
      if (!result.success) {
        console.warn(`[crosspost] Error generando variante para ${network}:`, result.error);
      }
    } catch (err: any) {
      console.warn(`[crosspost] Excepción generando variante para ${network}:`, err.message);
    }

    if (!text) {
      text = draft.content;
    }

    if (network === 'pinterest') {
      const titleMatch = text.match(/Título:\s*(.+?)\n/i);
      const descMatch = text.match(/Descripción:\s*([\s\S]+)$/i);
      title = titleMatch ? titleMatch[1].trim() : draft.title;
      text = descMatch ? descMatch[1].trim() : text.replace(/Título:.+\n?/i, '').trim();
      if (!text) text = draft.content.slice(0, 500);
    }

    if (network === 'youtube') {
      const titleMatch = text.match(/Título:\s*(.+?)\n/i);
      const descMatch = text.match(/Descripción:\s*([\s\S]+?)(?:\nTags:|$)/i);
      const tagsMatch = text.match(/Tags:\s*(.+?)\n?$/i);
      title = titleMatch ? titleMatch[1].trim().slice(0, 100) : draft.title.slice(0, 100);
      text = descMatch ? descMatch[1].trim() : text.replace(/Título:.+\n?/i, '').trim();
      if (!text) text = draft.content.slice(0, 5000);
      const tags = tagsMatch
        ? tagsMatch[1].split(',').map((t) => t.trim()).filter(Boolean).slice(0, 15)
        : [];
      variants.push({
        network,
        content: text,
        title,
        tags,
        max_length: config.maxLength,
        min_length: config.minLength,
      });
      continue;
    }

    if (network === 'twitter' && text.length > 280) {
      text = text.slice(0, 277) + '...';
    }

    variants.push({
      network,
      content: text,
      title,
      max_length: config.maxLength,
      min_length: config.minLength,
    });
  }

  return variants;
}

export const crosspostPreviewSchema = z.object({
  draft_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  networks: z.array(z.string()).default([]),
  website_ids: z.union([z.array(z.union([z.string(), z.number()])), z.string(), z.number()])
    .optional()
    .transform((v) => {
      if (!v) return [];
      const arr = Array.isArray(v) ? v : [v];
      return arr.map((x) => Number(x)).filter((n) => !isNaN(n) && n > 0);
    }),
});

export const crosspostPublishSchema = z.object({
  draft_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  variants: z.array(z.object({
    network: z.string(),
    content: z.string().min(1, 'El contenido no puede estar vacío'),
    title: z.string().optional(),
    tags: z.array(z.string()).optional(),
    account_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
    website_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
  })).min(1, 'Seleccioná al menos una variante para publicar'),
});

/**
 * launchConfirmSchema - Payload del lanzamiento unificado (CW-172).
 *
 * Igual que crosspostPublishSchema pero agrega: momento de disparo
 * (`now` o ISO 8601 futuro) y bloque opcional de campaña de email con la
 * misma agenda. Las variantes editables salen de la vista previa del
 * crosspost (una por red/destino seleccionado). Cada variante puede traer
 * `image_path` (imagen elegida en el wizard, pisa la heredada del borrador)
 * y `video_path` (video elegido en el wizard, solo para destinos que
 * soportan video), y el bloque de email puede traer `header_image` (hero
 * del email).
 */

/**
 * Networks that accept a `video_path` variant in the launch wizard.
 * Any other network with `video_path` is rejected with a clear error.
 */
export const VIDEO_CAPABLE_NETWORKS: readonly CrosspostNetwork[] = [
  'instagram',
  'facebook_page',
  'youtube',
  'tiktok',
  'linkedin_personal',
  'linkedin_page',
  'linkedin_community',
];

export const launchConfirmSchema = z.object({
  draft_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  when: z.string().min(1, 'Indicá cuándo lanzar'),
  variants: z.array(z.object({
    network: z.string(),
    content: z.string().min(1, 'El contenido no puede estar vacío'),
    title: z.string().optional(),
    tags: z.array(z.string()).optional(),
    account_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
    website_id: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
    image_path: z.string().optional().nullable(),
    video_path: z.string().optional().nullable(),
  })).default([]),
  email: z.object({
    enabled: z.boolean(),
    config_id: z.union([z.string(), z.number()]).transform((v) => Number(v)),
    subject: z.string().min(1, 'El asunto no puede estar vacío'),
    subject_variants: z.string().default(''),
    audience: z.string().min(1, 'La audiencia no puede estar vacía'),
    header_image: z.string().optional().nullable(),
  }).nullable().default(null),
}).superRefine((data, ctx) => {
  data.variants.forEach((variant, i) => {
    if (
      variant.video_path &&
      !(VIDEO_CAPABLE_NETWORKS as readonly string[]).includes(variant.network)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['variants', i, 'video_path'],
        message: `El destino ${variant.network} no soporta video`,
      });
    }
    // Instagram no publica texto solo: exige al menos una imagen o un video.
    if (variant.network === 'instagram' && !variant.image_path && !variant.video_path) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['variants', i, 'image_path'],
        message: 'Instagram requiere una imagen o un video: elegí al menos uno',
      });
    }
  });
});
