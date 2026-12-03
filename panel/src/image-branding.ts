/**
 * Superposición de marca corporativa sobre imágenes generadas por IA.
 * Usa @napi-rs/canvas para dibujar logo, slogan y datos de la marca.
 */
import * as Canvas from '@napi-rs/canvas';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { config } from './config';
import { getBrand } from './brand';

export interface BrandingOptions {
  logoPath?: string;
  slogan?: string;
  companyData?: string;
  position?: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
  overlayOpacity?: number;
  textColor?: string;
  accentColor?: string;
}

export interface BrandingResult {
  success: boolean;
  buffer?: Buffer;
  error?: string;
}

function getBrandingOptions(overrides?: Partial<BrandingOptions>): Required<BrandingOptions> {
  const brand = getBrand();
  const env = config.imageGeneration;
  return {
    logoPath: overrides?.logoPath || env?.brandingLogo || resolve(config.siteRoot, brand.logo_path),
    slogan: overrides?.slogan || env?.brandingSlogan || brand.slogan,
    companyData: overrides?.companyData || env?.brandingCompanyData || brand.company_data,
    position: overrides?.position || (env?.brandingPosition as any) || 'bottom-left',
    overlayOpacity: overrides?.overlayOpacity ?? env?.brandingOverlayOpacity ?? 0.72,
    textColor: overrides?.textColor || env?.brandingTextColor || brand.text_color,
    accentColor: overrides?.accentColor || env?.brandingAccentColor || brand.accent_color,
  };
}

function wrapText(ctx: any, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    const metrics = ctx.measureText(test);
    if (metrics.width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function applyBranding(
  inputBuffer: Buffer,
  _mimeType: string,
  overrides?: Partial<BrandingOptions>
): Promise<BrandingResult> {
  const opts = getBrandingOptions(overrides);

  try {
    const baseImage = await Canvas.loadImage(inputBuffer);
    const canvas = Canvas.createCanvas(baseImage.width, baseImage.height);
    const ctx = canvas.getContext('2d');

    // Dibujar imagen base
    ctx.drawImage(baseImage, 0, 0, baseImage.width, baseImage.height);

    const padding = Math.round(Math.min(baseImage.width, baseImage.height) * 0.03);
    const barHeight = Math.round(baseImage.height * 0.22);
    const barY = baseImage.height - barHeight;

    // Fondo oscuro semitransparente en la parte inferior
    ctx.fillStyle = `rgba(0, 8, 26, ${opts.overlayOpacity})`;
    ctx.fillRect(0, barY, baseImage.width, barHeight);

    // Línea de acento cian
    ctx.fillStyle = opts.accentColor;
    ctx.fillRect(0, barY, baseImage.width, Math.max(2, Math.round(baseImage.height * 0.005)));

    // Cargar logo si existe
    const logoPath = opts.logoPath;
    let logoWidth = 0;
    let logoHeight = 0;
    const maxLogoWidth = Math.round(baseImage.width * 0.28);
    const maxLogoHeight = Math.round(barHeight * 0.45);

    if (logoPath && existsSync(logoPath)) {
      const logo = await Canvas.loadImage(logoPath);
      const ratio = Math.min(maxLogoWidth / logo.width, maxLogoHeight / logo.height, 1);
      logoWidth = logo.width * ratio;
      logoHeight = logo.height * ratio;

      const logoX = padding;
      const logoY = barY + (barHeight - logoHeight) / 2;
      ctx.drawImage(logo, logoX, logoY, logoWidth, logoHeight);
    }

    // Configurar texto
    const fontSize = Math.max(14, Math.round(baseImage.height * 0.025));
    const smallFontSize = Math.max(11, Math.round(baseImage.height * 0.018));
    ctx.textBaseline = 'top';

    const textX = padding + logoWidth + padding;
    const textMaxWidth = baseImage.width - textX - padding;

    // Slogan
    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.fillStyle = opts.textColor;
    const sloganLines = wrapText(ctx, opts.slogan, textMaxWidth);
    let currentY = barY + padding;
    for (const line of sloganLines) {
      ctx.fillText(line, textX, currentY);
      currentY += fontSize * 1.3;
    }

    // Datos de empresa
    ctx.font = `${smallFontSize}px sans-serif`;
    ctx.fillStyle = opts.accentColor;
    const dataLines = wrapText(ctx, opts.companyData, textMaxWidth);
    currentY += padding / 2;
    for (const line of dataLines) {
      ctx.fillText(line, textX, currentY);
      currentY += smallFontSize * 1.3;
    }

    // Convertir a buffer WebP
    const webpBuffer = await canvas.encode('webp', 90);
    return { success: true, buffer: Buffer.from(webpBuffer) };
  } catch (err: any) {
    return { success: false, error: `Error aplicando branding: ${err.message}` };
  }
}
