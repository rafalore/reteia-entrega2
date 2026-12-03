import { assertAgentEnabled } from './agent-killswitch';
import { existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { resolve, join, extname, relative, isAbsolute } from 'path';
import { execFileSync } from 'child_process';
import * as Canvas from '@napi-rs/canvas';
import { config } from './config';
import { logger } from './logger';
import { validateUpload } from './uploads';
import { applyBranding, type BrandingOptions } from './image-branding';

const TARGET_WIDTH = 1200;
const TARGET_HEIGHT = 675;

export interface ImageVariantInfo {
  network: string;
  path: string;
  url: string;
  width: number;
  height: number;
  size: number;
}

export interface ProcessImageResult {
  success: boolean;
  url?: string;
  filename?: string;
  error?: string;
}

export interface ProcessImageOptions {
  targetDir?: 'blog' | 'generated';
  width?: number;
  height?: number;
  filename?: string;
  quality?: number;
  resize?: boolean;
}

export function getBlogImageDir(): string {
  const dir = resolve(config.siteRoot, 'public/blog');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export function getGeneratedImageDir(): string {
  const dir = resolve(config.siteRoot, 'public/generated');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export function getGeneratedVariantsDir(): string {
  const dir = resolve(config.siteRoot, 'public/generated/variants');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolvePublicImagePath(inputPath: string): string {
  if (!inputPath) return inputPath;
  if (inputPath.startsWith('/')) {
    return resolve(config.siteRoot, 'public', inputPath.replace(/^\//, ''));
  }
  if (inputPath.startsWith('public/')) {
    return resolve(config.siteRoot, inputPath);
  }
  return resolve(config.siteRoot, 'public', 'generated', 'references', inputPath);
}

/**
 * Public image directories that wizard-supplied image paths may point to.
 * Anything resolved outside these is rejected (LFI hardening).
 */
function publicImageDirs(): string[] {
  return [
    getBlogImageDir(),
    getGeneratedImageDir(),
    resolve(config.siteRoot, 'public/brand/references'),
    resolve(config.siteRoot, 'public/static/generated'),
  ];
}

/**
 * resolveSafeImageInputPath - Resolve a user-supplied imagePath strictly inside
 * the public image directories (LFI hardening).
 *
 * Accepts the same input shapes as resolvePublicImagePath but additionally
 * rejects paths escaping the allowlist (checked with path.relative so prefix
 * tricks do not pass) and requires the target to be an existing regular file.
 * Returns the absolute path when safe, or null otherwise.
 */
export function resolveSafeImageInputPath(inputPath: string): string | null {
  if (!inputPath || inputPath.includes('\0')) return null;
  const resolved = resolvePublicImagePath(inputPath);
  const inside = publicImageDirs().some((dir) => {
    const rel = relative(dir, resolved);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  });
  if (!inside) return null;
  try {
    if (!statSync(resolved).isFile()) return null;
  } catch {
    return null;
  }
  return resolved;
}

/**
 * sniffImageMime - Detect the real image format from magic bytes.
 *
 * Returns the MIME type matching the buffer signature (jpeg/png/gif/webp) or
 * null when the buffer does not look like a supported image. Used to re-verify
 * the declared Content-Type of uploads (defense against polyglot files).
 */
export function sniffImageMime(buffer: Buffer): string | null {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) return 'image/png';
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) return 'image/gif';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function sanitizeFilename(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function processUploadedImage(
  buffer: Buffer,
  mimeType: string,
  originalName: string,
  slug?: string,
  options: ProcessImageOptions = {}
): ProcessImageResult {
  // Tamaño y formato se validan contra la política unificada de uploads.ts.
  const checked = validateUpload({ size: buffer.length, mime: mimeType, name: originalName }, 'image');
  if (!checked.ok) {
    return { success: false, error: checked.error };
  }
  // Magic bytes are re-verified at ingestion (image-master reference upload) and
  // after reading (llm.ts imageToBase64DataUrl); this path stays MIME-only.

  try {
    const targetDir = options.targetDir || 'blog';
    const dir = targetDir === 'generated' ? getGeneratedImageDir() : getBlogImageDir();
    let filename: string;
    if (options.filename) {
      filename = options.filename;
    } else {
      const baseSlug = sanitizeFilename(slug || originalName.replace(extname(originalName), ''));
      const timestamp = Date.now();
      filename = `${baseSlug}-hero-${timestamp}.webp`;
    }
    const filepath = join(dir, filename);

    const quality = options.quality ?? 85;
    const width = options.width ?? TARGET_WIDTH;
    const height = options.height ?? TARGET_HEIGHT;
    const resize = options.resize !== false;

    const args: string[] = ['-'];
    if (resize) {
      args.push('-resize', `${width}x${height}^`, '-gravity', 'center', '-extent', `${width}x${height}`);
    }
    args.push('-quality', String(quality), '-format', 'webp', filepath);

    // ImageMagick: resize (opcional) y convertir a webp quality 85
    execFileSync('convert', args, { input: buffer });

    const url = targetDir === 'generated' ? `/generated/${filename}` : `/blog/${filename}`;
    return { success: true, url, filename };
  } catch (err: any) {
    return { success: false, error: `Error al procesar imagen: ${err.message}` };
  }
}

export interface NetworkSize {
  width: number;
  height: number;
}

export function parseSize(size: string): NetworkSize {
  const [w, h] = size.split('x').map((v) => parseInt(v.trim(), 10));
  return { width: Number.isFinite(w) ? w : 1024, height: Number.isFinite(h) ? h : 1024 };
}

/**
 * Recorta/resizea una imagen master a las dimensiones objetivo usando cover centrado.
 * Si la imagen es más ancha que el objetivo, escala por altura y recorta los costados.
 * Si es más alta, escala por ancho y recorta arriba/abajo.
 */
async function cropResizeToSize(
  sourceBuffer: Buffer,
  targetWidth: number,
  targetHeight: number
): Promise<Buffer> {
  const image = await Canvas.loadImage(sourceBuffer);
  const srcWidth = image.width;
  const srcHeight = image.height;
  const targetRatio = targetWidth / targetHeight;
  const sourceRatio = srcWidth / srcHeight;

  let sx = 0;
  let sy = 0;
  let sWidth = srcWidth;
  let sHeight = srcHeight;

  if (sourceRatio > targetRatio) {
    // Imagen más ancha: recortar costados
    sWidth = Math.round(srcHeight * targetRatio);
    sx = Math.round((srcWidth - sWidth) / 2);
  } else if (sourceRatio < targetRatio) {
    // Imagen más alta: recortar arriba/abajo
    sHeight = Math.round(srcWidth / targetRatio);
    sy = Math.round((srcHeight - sHeight) / 2);
  }

  const canvas = Canvas.createCanvas(targetWidth, targetHeight);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, sx, sy, sWidth, sHeight, 0, 0, targetWidth, targetHeight);
  return Buffer.from(await canvas.encode('webp', 90));
}

export async function generateImageVariants(
  masterPath: string,
  networkSizes: Record<string, NetworkSize>,
  networks: string[],
  slug: string,
  branding?: boolean | Partial<BrandingOptions>
): Promise<ImageVariantInfo[]> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  const variants: ImageVariantInfo[] = [];
  const masterFilePath = resolvePublicImagePath(masterPath);
  if (!existsSync(masterFilePath)) {
    logger.error(`[generateImageVariants] Master no encontrado: ${masterPath}`);
    return variants;
  }

  let masterBuffer: Buffer;
  try {
    masterBuffer = Buffer.from(await Bun.file(masterFilePath).arrayBuffer());
  } catch (err: any) {
    logger.error(`[generateImageVariants] Error leyendo master: ${err.message}`);
    return variants;
  }

  const dir = getGeneratedVariantsDir();
  const safeSlug = sanitizeFilename(slug || 'gen');
  const timestamp = Date.now();

  for (const network of networks) {
    const size = networkSizes[network];
    if (!size) {
      logger.warn(`[generateImageVariants] Red no soportada: ${network}`);
      continue;
    }

    try {
      let buffer = await cropResizeToSize(masterBuffer, size.width, size.height);

      const shouldBrand = branding === true || (branding && typeof branding === 'object');
      if (shouldBrand) {
        const brandingOpts = typeof branding === 'object' ? branding : {};
        const branded = await applyBranding(buffer, 'image/webp', brandingOpts);
        if (branded.success && branded.buffer) {
          buffer = branded.buffer;
        } else {
          logger.warn(`[generateImageVariants] Branding falló para ${network}: ${branded.error}`);
        }
      }

      const filename = `${safeSlug}-${network}-${timestamp}.webp`;
      const filepath = join(dir, filename);
      await Bun.write(filepath, buffer);

      const url = `/generated/variants/${filename}`;
      variants.push({
        network,
        path: url,
        url,
        width: size.width,
        height: size.height,
        size: buffer.length,
      });
      logger.info(`[generateImageVariants] Variante ${network} generada: ${url} (${size.width}x${size.height})`);
    } catch (err: any) {
      logger.error(`[generateImageVariants] Error generando variante ${network}: ${err.message}`);
    }
  }

  return variants;
}

/**
 * Lista imágenes generadas disponibles para usar como referencia en videos.
 * Busca en public/generated, public/generated/references y public/static/generated.
 * Devuelve paths públicos (ej: /generated/...).
 */
export function listGeneratedImages(): string[] {
  const dirs = [
    getGeneratedImageDir(),
    resolve(config.siteRoot, 'public/generated/references'),
    resolve(config.siteRoot, 'public/static/generated'),
  ];
  const extensions = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif']);
  const images: string[] = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    try {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = extname(entry.name).toLowerCase();
        if (!extensions.has(ext)) continue;
        const absPath = join(dir, entry.name);
        let publicPath: string;
        if (absPath.includes('/public/static/generated')) {
          publicPath = `/static/generated/${entry.name}`;
        } else if (absPath.includes('/public/generated/')) {
          const rel = absPath.split('/public/generated/')[1];
          publicPath = `/generated/${rel}`;
        } else if (absPath.includes('/public/')) {
          const rel = absPath.split('/public/')[1];
          publicPath = `/${rel}`;
        } else {
          publicPath = `/generated/${entry.name}`;
        }
        images.push(publicPath.replace(/\\/g, '/'));
      }
    } catch (err: any) {
      logger.warn('[listGeneratedImages] Error leyendo', dir, err.message);
    }
  }
  // Ordenar por nombre descendente (más recientes primero, si el nombre incluye timestamp)
  return Array.from(new Set(images)).sort((a, b) => b.localeCompare(a));
}
