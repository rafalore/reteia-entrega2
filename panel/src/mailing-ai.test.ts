/**
 * mailing-ai.test.ts - Tests for the mailing AI campaign engine (CW-190 2a).
 *
 * Covers:
 *   - absoluteMediaUrl: relative + base → absolute, absolute passthrough,
 *     trailing-slash normalization, empty input.
 *   - buildEmailHtml: 600px table layout, MSO conditional wrappers, fully
 *     inlined styles, HTML escaping, text-only social links, always-present
 *     unsubscribe link, zero <script> and zero onclick.
 *   - generateCampaignWithAI: LLM mocked via __setLlmGeneratorForTest
 *     (structured JSON, fenced JSON, overrides, hero image embedding, error
 *     paths, empty brief rejection).
 *   - generateCampaignHeroImage: image generator mocked via
 *     __setImageGeneratorForTest (absolute URL from config.panelUrl, error
 *     propagation, empty prompt).
 *
 * No real provider, API or production database is touched.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  absoluteMediaUrl,
  buildEmailHtml,
  generateCampaignWithAI,
  generateCampaignHeroImage,
  __setLlmGeneratorForTest,
  __setImageGeneratorForTest,
  type CampaignAIBrief,
} from './mailing-ai';
import { config } from './config';

const VALID_LLM_JSON = JSON.stringify({
  subject: 'Lanzamos la nueva plataforma de conectividad',
  previewText: 'Conocé todo lo que podés hacer con la nueva solución.',
  heroTitle: 'Tu red, más simple que nunca',
  heroSubtitle: 'Gestioná todo desde un solo panel.',
  features: [
    { title: 'Instalación sin complicaciones', text: 'Nos ocupamos de todo el proceso.' },
    { title: 'Soporte cercano', text: 'Equipo real que responde.' },
  ],
  benefits: ['Ahorro de tiempo', 'Menos costos', 'Más control'],
  ctaLabel: 'Quiero saber más',
});

function llmReturning(text: string) {
  return async (_options: any) => ({ success: true, text, provider: 'test', model: 'test' });
}

describe('mailing-ai: absoluteMediaUrl', () => {
  it('convierte ruta pública relativa en URL absoluta', () => {
    expect(absoluteMediaUrl('/static/uploads/image/x.png', 'https://panel.example.com'))
      .toBe('https://panel.example.com/static/uploads/image/x.png');
  });

  it('normaliza la barra final del base', () => {
    expect(absoluteMediaUrl('/generated/hero.webp', 'https://panel.example.com/'))
      .toBe('https://panel.example.com/generated/hero.webp');
  });

  it('agrega la barra inicial si falta', () => {
    expect(absoluteMediaUrl('generated/hero.webp', 'https://panel.example.com'))
      .toBe('https://panel.example.com/generated/hero.webp');
  });

  it('deja pasar las URLs ya absolutas sin tocarlas', () => {
    expect(absoluteMediaUrl('https://cdn.example.com/x.png', 'https://panel.example.com'))
      .toBe('https://cdn.example.com/x.png');
    expect(absoluteMediaUrl('http://otro.example.com/x.png', 'https://panel.example.com'))
      .toBe('http://otro.example.com/x.png');
  });

  it('ruta vacía devuelve cadena vacía', () => {
    expect(absoluteMediaUrl('', 'https://panel.example.com')).toBe('');
  });
});

describe('mailing-ai: buildEmailHtml', () => {
  const baseSections = {
    hero: { title: 'Gran novedad', subtitle: 'Para tu empresa', imageUrl: '/generated/hero.webp' },
    features: [{ title: 'Feature 1', text: 'Texto de la feature.' }],
    benefits: ['Beneficio A', 'Beneficio B'],
    cta: { label: 'Más información', url: 'https://example.com/cta' },
    footer: {
      companyName: 'Comway',
      tagline: 'Conectamos tu empresa',
      socialLinks: {
        instagram: 'https://instagram.com/comway',
        facebook: 'https://facebook.com/comway',
        linkedin: 'https://linkedin.com/company/comway',
        whatsapp: 'https://wa.me/5491100000000',
      },
      unsubscribeUrl: 'https://panel.example.com/unsub',
    },
    brandColor: '#22aa55',
  };

  it('arma un documento completo con ancho 600px y tablas', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('width:600px;max-width:600px');
    expect(html).toContain('cellpadding="0"');
    expect(html).toContain('cellspacing="0"');
  });

  it('incluye wrappers condicionales para MSO en secciones clave', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).toContain('<!--[if gte mso 9]>');
    expect(html).toContain('<!--[if mso]>');
  });

  it('inserta la imagen del hero cuando imageUrl está presente', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).toContain('src="/generated/hero.webp"');
    expect(html).toContain('Gran novedad');
    expect(html).toContain('Para tu empresa');
  });

  it('renderiza el hero sin imagen cuando no hay imageUrl', () => {
    const html = buildEmailHtml({ ...baseSections, hero: { title: 'Solo texto' } });
    expect(html).toContain('Solo texto');
    expect(html).not.toContain('<img');
  });

  it('usa el color de marca en hero y CTA', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).toContain('#22aa55');
  });

  it('cae al color default #1a8cff con brandColor inválido', () => {
    const html = buildEmailHtml({ ...baseSections, brandColor: 'rojo' });
    expect(html).toContain('#1a8cff');
    expect(html).not.toContain('rojo');
  });

  it('incluye features y beneficios', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).toContain('Feature 1');
    expect(html).toContain('Texto de la feature.');
    expect(html).toContain('Beneficio A');
    expect(html).toContain('&bull;');
  });

  it('renderiza el CTA como botón con border-radius y url', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).toContain('border-radius:6px');
    expect(html).toContain('href="https://example.com/cta"');
    expect(html).toContain('Más información');
  });

  it('incluye redes sociales como enlaces de texto (sin íconos alojados)', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).toContain('>Instagram</a>');
    expect(html).toContain('>Facebook</a>');
    expect(html).toContain('>LinkedIn</a>');
    expect(html).toContain('>WhatsApp</a>');
    expect(html).toContain('href="https://instagram.com/comway"');
    // Solo el hero usa <img>; los íconos sociales son texto, no imágenes externas.
    const imgCount = html.split('<img').length - 1;
    expect(imgCount).toBe(1);
  });

  it('el link de desuscripción SIEMPRE está presente, incluso sin footer', () => {
    const withFooter = buildEmailHtml(baseSections);
    expect(withFooter).toContain('href="https://panel.example.com/unsub"');
    expect(withFooter.toLowerCase()).toContain('darse de baja');

    const withoutFooter = buildEmailHtml({ hero: { title: 'Hola' } });
    expect(withoutFooter.toLowerCase()).toContain('darse de baja');
    expect(withoutFooter).toContain('{{unsubscribe_url}}');
    expect(withoutFooter).toContain('Tu empresa');
  });

  it('escapa HTML inyectado en textos (XSS)', () => {
    const html = buildEmailHtml({
      hero: { title: '<script>alert(1)</script>' },
      cta: { label: '"><img src=x>', url: 'https://example.com' },
      footer: { companyName: '<b>Empresa</b>' },
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&quot;&gt;&lt;img');
    expect(html).toContain('&lt;b&gt;Empresa&lt;/b&gt;');
  });

  it('no contiene scripts ni handlers inline', () => {
    const html = buildEmailHtml(baseSections);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('onload');
    expect(html).not.toContain('javascript:');
  });
});

describe('mailing-ai: generateCampaignWithAI', () => {
  beforeEach(() => {
    __setLlmGeneratorForTest(llmReturning(VALID_LLM_JSON));
  });

  afterEach(() => {
    __setLlmGeneratorForTest();
    __setImageGeneratorForTest();
  });

  const brief: CampaignAIBrief = {
    brief: 'Comunicar el lanzamiento de la nueva plataforma de conectividad para pymes.',
    goal: 'lanzamiento',
    tone: 'profesional',
    companyName: 'Comway',
    socialLinks: { website: 'https://comway.example.com' },
  };

  it('genera asunto, preview y HTML completo desde el JSON del LLM', async () => {
    const campaign = await generateCampaignWithAI(brief);
    expect(campaign.subject).toBe('Lanzamos la nueva plataforma de conectividad');
    expect(campaign.previewText).toContain('nueva solución');
    expect(campaign.html).toContain('Tu red, más simple que nunca');
    expect(campaign.html).toContain('Gestioná todo desde un solo panel.');
    expect(campaign.html).toContain('Instalación sin complicaciones');
    expect(campaign.html).toContain('Ahorro de tiempo');
    expect(campaign.html).toContain('Quiero saber más');
    expect(campaign.html).toContain('href="https://comway.example.com"');
    expect(campaign.html.toLowerCase()).toContain('darse de baja');
  });

  it('pide el CTA del brief al LLM (el prompt lo incluye)', async () => {
    let seenPrompt = '';
    __setLlmGeneratorForTest(async (options: any) => {
      seenPrompt = options.prompt;
      return { success: true, text: VALID_LLM_JSON, provider: 'test', model: 'test' };
    });
    await generateCampaignWithAI({ ...brief, ctaLabel: 'Pedir demo' });
    expect(seenPrompt).toContain('Pedir demo');
    expect(seenPrompt).toContain('email');
    expect(seenPrompt).toContain(brief.brief);
  });

  it('respeta voseo: el brief llega al prompt y el JSON se integra tal cual', async () => {
    const campaign = await generateCampaignWithAI(brief);
    expect(campaign.html).toContain('Más control');
  });

  it('el ctaLabel del brief gana sobre el del LLM', async () => {
    const campaign = await generateCampaignWithAI({ ...brief, ctaLabel: 'Contactanos' });
    expect(campaign.html).toContain('Contactanos');
    expect(campaign.html).not.toContain('Quiero saber más');
  });

  it('usa el CTA default "Más información" cuando nadie lo define', async () => {
    const jsonWithoutCta = JSON.stringify({
      subject: 'S', previewText: 'P', heroTitle: 'H', heroSubtitle: '', features: [], benefits: [],
    });
    __setLlmGeneratorForTest(llmReturning(jsonWithoutCta));
    const campaign = await generateCampaignWithAI({ brief: 'x' });
    expect(campaign.html).toContain('Más información');
  });

  it('inserta heroImageUrl en el hero cuando viene en el brief', async () => {
    const campaign = await generateCampaignWithAI({
      ...brief,
      heroImageUrl: 'https://cdn.example.com/hero.png',
    });
    expect(campaign.html).toContain('src="https://cdn.example.com/hero.png"');
  });

  it('el hero va sin imagen cuando no hay heroImageUrl', async () => {
    const campaign = await generateCampaignWithAI(brief);
    expect(campaign.html).not.toContain('<img');
  });

  it('parsea JSON envuelto en bloques de código markdown', async () => {
    __setLlmGeneratorForTest(llmReturning(`\n\`\`\`json\n${VALID_LLM_JSON}\n\`\`\`\nListo.`));
    const campaign = await generateCampaignWithAI(brief);
    expect(campaign.subject).toBe('Lanzamos la nueva plataforma de conectividad');
  });

  it('rechaza un brief vacío', async () => {
    await expect(generateCampaignWithAI({ brief: '   ' })).rejects.toThrow('obligatorio');
    await expect(generateCampaignWithAI({ brief: '' })).rejects.toThrow('obligatorio');
  });

  it('lanza error legible cuando el LLM falla', async () => {
    __setLlmGeneratorForTest(async () => ({ success: false, text: '', provider: 'test', model: 'test', error: 'Todos los proveedores fallaron.' }));
    await expect(generateCampaignWithAI(brief)).rejects.toThrow('Todos los proveedores fallaron.');
  });

  it('lanza error cuando la respuesta no es JSON', async () => {
    __setLlmGeneratorForTest(llmReturning('No tengo idea de qué pedís.'));
    await expect(generateCampaignWithAI(brief)).rejects.toThrow('JSON');
  });

  it('usa fallback de asunto desde el brief cuando el LLM omite campos', async () => {
    const partial = JSON.stringify({ previewText: 'Solo preview' });
    __setLlmGeneratorForTest(llmReturning(partial));
    const campaign = await generateCampaignWithAI({ brief: 'Lanzamiento de fibra para pymes' });
    expect(campaign.subject).toBe('Lanzamiento de fibra para pymes');
    expect(campaign.previewText).toBe('Solo preview');
  });
});

describe('mailing-ai: generateCampaignHeroImage', () => {
  afterEach(() => {
    __setImageGeneratorForTest();
    __setLlmGeneratorForTest();
  });

  it('devuelve la URL absoluta servida por el panel', async () => {
    __setImageGeneratorForTest(async () => ({ success: true, path: '/generated/mailing-hero-123.webp' }));
    const result = await generateCampaignHeroImage('Hero futurista de datacenter');
    expect(result.success).toBe(true);
    expect(result.url).toBe(`${config.panelUrl.replace(/\/+$/, '')}/generated/mailing-hero-123.webp`);
  });

  it('propaga el error cuando la generación falla', async () => {
    __setImageGeneratorForTest(async () => ({ success: false, error: 'Falta IMAGE_API_KEY.' }));
    const result = await generateCampaignHeroImage('Hero');
    expect(result.success).toBe(false);
    expect(result.error).toContain('IMAGE_API_KEY');
  });

  it('rechaza un prompt vacío sin llamar al generador', async () => {
    let called = false;
    __setImageGeneratorForTest(async () => { called = true; return { success: true, path: '/x.webp' }; });
    const result = await generateCampaignHeroImage('   ');
    expect(result.success).toBe(false);
    expect(called).toBe(false);
  });
});
