import { generateContent, buildSystemPrompt } from './llm';
import { generateImage, buildImagePromptFromUserPrompt, NETWORK_SIZES } from './image-generation';
import {
  createSocialcoreKitCampaign,
  updateSocialcoreKitCampaign,
  createSocialcoreKitAsset,
  listSocialcoreKitAssetsByCampaign,
  registerGeneratedMediaAsset,
  getPromptByName,
  getPromptByType,
  getSocialcoreKitCampaignById,
  type SocialcoreKitCampaign,
  type SocialcoreKitAsset,
} from './db';
import { getBrand } from './brand';
import { logger } from './logger';

export const SOCIALCORE_KIT_NETWORKS = [
  'linkedin',
  'twitter',
  'facebook',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'google_business',
] as const;

export const SOCIALCORE_KIT_ASSET_TYPES = ['copy', 'image', 'hashtags', 'cta'] as const;

export type SocialcoreKitNetwork = (typeof SOCIALCORE_KIT_NETWORKS)[number];
export type SocialcoreKitAssetType = (typeof SOCIALCORE_KIT_ASSET_TYPES)[number];

export interface GenerateKitInput {
  theme: string;
  networks: SocialcoreKitNetwork[];
  assetTypes: SocialcoreKitAssetType[];
  userId: number;
}

export interface GenerateKitResult {
  success: boolean;
  campaign?: SocialcoreKitCampaign;
  assets?: SocialcoreKitAsset[];
  error?: string;
}

export function isSocialcoreKitNetwork(value: string): value is SocialcoreKitNetwork {
  return SOCIALCORE_KIT_NETWORKS.includes(value as SocialcoreKitNetwork);
}

export function getSocialcoreKitMasterPrompt(): string {
  const prompt = getPromptByType('socialcore_kit_master') || getPromptByName('socialcore_kit_master');
  const fallback = `Sos el generador de kits de lanzamiento de {{website_name}} para {{company_name}}.

Voz de marca:
- Español neutro, profesional, educado y claro.
- Sin lunfardo, jerga regional ni emojis excesivos.
- Sin metatexto.
- Técnico pero accesible; sin inventar datos.

Formato por red:
- LinkedIn: post profesional, 150-250 palabras, 3-5 hashtags.
- X / Twitter: mensaje conciso con gancho, máximo 280 caracteres, 1-2 hashtags.
- Facebook: tono conversacional, ligeramente más largo.
- Instagram: caption visual, líneas cortas, bloque de hashtags.

CTA: devolvé 3 variantes cortas.
Hashtags: devolvé 8-12 hashtags relevantes.
Imagen: prompt técnico en inglés, sin texto/logos, con colores de marca.`;
  const raw = prompt?.content || fallback;
  return raw.replace(/\{\{company_name\}\}/g, getBrand().company_name)
    .replace(/\{\{website_name\}\}/g, getBrand().website_name)
    .replace(/\{\{primary_color\}\}/g, getBrand().primary_color)
    .replace(/\{\{accent_color\}\}/g, getBrand().accent_color);
}

function buildKitSystemPrompt(): string {
  return buildSystemPrompt(getSocialcoreKitMasterPrompt());
}

function networkLabel(network: string): string {
  const labels: Record<string, string> = {
    linkedin: 'LinkedIn',
    twitter: 'X / Twitter',
    facebook: 'Facebook',
    instagram: 'Instagram',
    bluesky: 'Bluesky',
    tiktok: 'TikTok',
    pinterest: 'Pinterest',
    google_business: 'Google Business',
  };
  return labels[network] || network;
}

function networkConstraints(network: string): string {
  switch (network) {
    case 'linkedin':
      return 'Post profesional para LinkedIn, 150-250 palabras, párrafos cortos, 3-5 hashtags al final. Sin título. Sin metatexto.';
    case 'twitter':
      return 'Post para X / Twitter, máximo 280 caracteres, gancho inicial fuerte, 1-2 hashtags. Sin metatexto.';
    case 'facebook':
      return 'Post para Facebook, tono conversacional y cercano, extensión media, emojis opcionales. Sin metatexto.';
    case 'instagram':
      return 'Caption para Instagram, líneas cortas, emojis moderados, bloque de hashtags al final. Sin metatexto.';
    case 'bluesky':
      return 'Post para Bluesky, tono conversacional, puede ser más extenso que X, 2-4 hashtags. Sin metatexto.';
    case 'tiktok':
      return 'Caption / guión corto para TikTok, frases directas, CTA claro, hashtags. Sin metatexto.';
    case 'pinterest':
      return 'Descripción para Pin de Pinterest, título llamativo + descripción + hashtags. Sin metatexto.';
    case 'google_business':
      return 'Post de actualización para Google Business Profile, tono profesional y local, entre 200 y 1500 caracteres, CTA suave. Sin metatexto.';
    default:
      return 'Post profesional para redes sociales, en español neutro. Sin metatexto.';
  }
}

async function generateCopyForNetwork(theme: string, network: string): Promise<string> {
  const prompt = `Tema de lanzamiento: "${theme}"\n\nRed objetivo: ${networkLabel(network)}.\n${networkConstraints(network)}\n\nGenerá el texto listo para publicar.`;
  const result = await generateContent({ prompt, system: buildKitSystemPrompt(), maxTokens: 600 });
  if (!result.success) {
    logger.warn(`[socialcore-kit] Error generando copy para ${network}: ${result.error}`);
    return `No se pudo generar el copy para ${networkLabel(network)}.`;
  }
  return result.text.trim();
}

async function generateHashtags(theme: string): Promise<string> {
  const prompt = `Tema de lanzamiento: "${theme}".\n\nGenerá 8-12 hashtags relevantes combinando marca, industria y alcance local. Devolvé solo la lista de hashtags separados por espacios, sin numerar ni explicar.`;
  const result = await generateContent({ prompt, system: buildKitSystemPrompt(), maxTokens: 200 });
  if (!result.success) {
    logger.warn(`[socialcore-kit] Error generando hashtags: ${result.error}`);
    return '#Reteia #Marketing #IA';
  }
  return result.text.trim();
}

async function generateCtaVariants(theme: string): Promise<string> {
  const prompt = `Tema de lanzamiento: "${theme}".\n\nGenerá 3 variantes cortas de call-to-action (CTA) para publicaciones de redes sociales. Una orientada a "agendar demo", otra a "conocer más" y otra a "compartir". Devolvé solo las 3 variantes, una por línea, sin numerar ni explicar.`;
  const result = await generateContent({ prompt, system: buildKitSystemPrompt(), maxTokens: 200 });
  if (!result.success) {
    logger.warn(`[socialcore-kit] Error generando CTAs: ${result.error}`);
    return 'Agendá una demo.\nConocé más en nuestro sitio.\nCompartí si te resulta útil.';
  }
  return result.text.trim();
}

async function generateImageForNetwork(theme: string, network: string): Promise<string | undefined> {
  const size = NETWORK_SIZES[network] || NETWORK_SIZES.linkedin;
  const userPrompt = `Professional technology launch visual for "${theme}". ${networkLabel(network)} banner ${size.width}x${size.height}. Dark background with brand accent glow, abstract social media / AI dashboard / network infrastructure mood. No text, no logos, no letters, no URLs.`;
  const finalPrompt = buildImagePromptFromUserPrompt(userPrompt, network);
  const result = await generateImage({
    prompt: finalPrompt,
    slug: 'socialcore-kit',
    network,
    branding: true,
  });
  if (!result.success) {
    logger.warn(`[socialcore-kit] Error generando imagen para ${network}: ${result.error}`);
    return undefined;
  }
  return result.path || result.url;
}

export async function generateSocialcoreKitCampaign(input: GenerateKitInput): Promise<GenerateKitResult> {
  const { theme, networks, assetTypes, userId } = input;
  if (!theme.trim()) {
    return { success: false, error: 'El tema de lanzamiento es obligatorio.' };
  }
  if (!networks.length) {
    return { success: false, error: 'Seleccioná al menos una red social.' };
  }
  if (!assetTypes.length) {
    return { success: false, error: 'Seleccioná al menos un tipo de asset.' };
  }

  const campaign = createSocialcoreKitCampaign({
    theme: theme.trim(),
    networks,
    status: 'generating',
    createdBy: userId,
  });

  const generateCopy = assetTypes.includes('copy');
  const generateImages = assetTypes.includes('image');
  const generateHashtagsFlag = assetTypes.includes('hashtags');
  const generateCtaFlag = assetTypes.includes('cta');

  let anyError = false;

  try {
    if (generateCopy) {
      for (const network of networks) {
        const copy = await generateCopyForNetwork(theme, network);
        createSocialcoreKitAsset({
          campaignId: campaign.id,
          network,
          assetType: 'copy',
          content: copy,
        });
      }
    }

    if (generateHashtagsFlag) {
      const hashtags = await generateHashtags(theme);
      createSocialcoreKitAsset({
        campaignId: campaign.id,
        network: 'all',
        assetType: 'hashtags',
        content: hashtags,
      });
    }

    if (generateCtaFlag) {
      const ctas = await generateCtaVariants(theme);
      createSocialcoreKitAsset({
        campaignId: campaign.id,
        network: 'all',
        assetType: 'cta',
        content: ctas,
      });
    }

    if (generateImages) {
      for (const network of networks) {
        const imagePath = await generateImageForNetwork(theme, network);
        let mediaAssetId: number | null = null;
        if (imagePath) {
          const mediaAsset = registerGeneratedMediaAsset(imagePath, 'image', `Kit Reteia - ${networkLabel(network)}`, 'socialcore-kit');
          if (mediaAsset) {
            mediaAssetId = mediaAsset.id;
          }
        }
        createSocialcoreKitAsset({
          campaignId: campaign.id,
          network,
          assetType: 'image',
          content: imagePath || '',
          mediaAssetId,
        });
        if (!imagePath) anyError = true;
      }
    }

    updateSocialcoreKitCampaign(campaign.id, { status: 'completed' });
    const assets = listSocialcoreKitAssetsByCampaign(campaign.id);
    return {
      success: true,
      campaign: getSocialcoreKitCampaignById(campaign.id),
      assets,
    };
  } catch (err: any) {
    logger.error('[socialcore-kit] Error generando kit:', err.message);
    updateSocialcoreKitCampaign(campaign.id, { status: 'error' });
    return {
      success: false,
      error: err.message || 'Error generando el kit de lanzamiento.',
      campaign: getSocialcoreKitCampaignById(campaign.id),
      assets: listSocialcoreKitAssetsByCampaign(campaign.id),
    };
  }
}
