/**
 * @file image-composer.ts
 * @brief Layer-based image compositor using @napi-rs/canvas.
 *
 * @description
 * Renders user-defined compositions on top of a base image. Layers are stored as
 * JSON in `ImageComposition` records and may contain text, images and simple
 * shapes. The output is a webp file saved under `public/generated/compositions`
 * and the database record is updated with the resulting public path.
 *
 * Responsibilities:
 *   - Parse layer JSON from an `ImageComposition` record.
 *   - Resolve public asset paths to absolute filesystem paths.
 *   - Render text, image and shape layers with opacity support.
 *   - Encode and save the final composition as webp.
 *   - Normalize raw layer objects into typed `CompositionLayer` objects.
 *
 * Related files:
 *   - `config.ts`: site root for path resolution.
 *   - `db.ts`: `ImageComposition` type and persistence.
 *   - `logger.ts`: logging.
 *   - `@napi-rs/canvas`: rendering backend.
 */

import * as Canvas from '@napi-rs/canvas';
import { existsSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import { config } from './config';
import { logger } from './logger';
import type { ImageComposition } from './db';
import { updateImageComposition } from './db';

/**
 * @summary Text layer definition.
 */
export interface TextLayer {
  type: 'text';
  text: string;
  x: number;
  y: number;
  fontSize?: number;
  color?: string;
  fontFamily?: string;
  bold?: boolean;
  opacity?: number;
}

/**
 * @summary Image layer definition.
 */
export interface ImageLayer {
  type: 'image';
  src: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  opacity?: number;
}

/**
 * @summary Shape layer definition.
 */
export interface ShapeLayer {
  type: 'shape';
  shape: 'rectangle' | 'ellipse';
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  opacity?: number;
}

/** Union of all supported layer types. */
export type CompositionLayer = TextLayer | ImageLayer | ShapeLayer;

/**
 * @summary Result of rendering a composition.
 */
export interface RenderCompositionResult {
  /** Whether the composition rendered and saved. */
  success: boolean;
  /** Public path to the rendered webp. */
  path?: string;
  /** Error message on failure. */
  error?: string;
}

/**
 * @summary Parse the layers JSON stored in an image composition record.
 *
 * @param composition - Database composition record.
 * @returns Array of typed layers or empty array on parse error.
 */
function parseLayers(composition: ImageComposition): CompositionLayer[] {
  try {
    const parsed = JSON.parse(composition.layers || '[]');
    if (Array.isArray(parsed)) return parsed as CompositionLayer[];
  } catch (e: any) {
    logger.warn('[image-composer] Capas inválidas:', e.message);
  }
  return [];
}

/**
 * @summary Resolve a public asset path to an absolute filesystem path.
 * @description Handles leading `/`, `public/` and bare relative paths.
 *
 * @param inputPath - Public or relative path.
 * @returns Absolute filesystem path.
 */
function resolvePublicPath(inputPath: string): string {
  if (!inputPath) return inputPath;
  if (inputPath.startsWith('/')) {
    return resolve(config.siteRoot, 'public', inputPath.replace(/^\//, ''));
  }
  if (inputPath.startsWith('public/')) {
    return resolve(config.siteRoot, inputPath);
  }
  return resolve(config.siteRoot, 'public', inputPath);
}

/**
 * @summary Execute a canvas drawing function with a temporary global alpha.
 * @description Restores the previous `globalAlpha` value in a `finally` block.
 *
 * @param ctx - Canvas 2D context.
 * @param opacity - Desired opacity clamped to [0, 1].
 * @param fn - Drawing function to run.
 */
function withOpacity(ctx: any, opacity: number, fn: () => void) {
  const previous = ctx.globalAlpha;
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  try {
    fn();
  } finally {
    ctx.globalAlpha = previous;
  }
}

/**
 * @summary Render a composition to a webp file.
 * @description Loads the base image, draws all layers in order, encodes the
 * canvas as webp and saves it. The database record is updated with the public
 * path. Individual layer errors are logged but do not abort the whole render.
 *
 * @param composition - Composition record to render.
 * @returns Render result with public path.
 *
 * @example
 * ```ts
 * const result = await renderComposition(composition);
 * if (result.success) console.log(result.path);
 * ```
 */
export async function renderComposition(composition: ImageComposition): Promise<RenderCompositionResult> {
  const basePath = resolvePublicPath(composition.base_image_path);
  if (!existsSync(basePath)) {
    return { success: false, error: `Imagen base no encontrada: ${composition.base_image_path}` };
  }

  try {
    const baseImage = await Canvas.loadImage(basePath);
    const canvas = Canvas.createCanvas(baseImage.width, baseImage.height);
    const ctx = canvas.getContext('2d');

    ctx.drawImage(baseImage, 0, 0, baseImage.width, baseImage.height);

    const layers = parseLayers(composition);
    for (const layer of layers) {
      try {
        await renderLayer(ctx, layer, baseImage.width, baseImage.height);
      } catch (err: any) {
        logger.warn('[image-composer] Error dibujando capa:', err.message, layer);
      }
    }

    const outputDir = resolve(config.siteRoot, 'public/generated/compositions');
    mkdirSync(outputDir, { recursive: true });

    const timestamp = Date.now();
    const outputName = `composition-${composition.id}-${timestamp}.webp`;
    const outputPath = resolve(outputDir, outputName);

    const webpBuffer = await canvas.encode('webp', 90);
    await Bun.write(outputPath, webpBuffer);

    const publicPath = `/generated/compositions/${outputName}`;
    updateImageComposition(composition.id, { output_path: publicPath });

    logger.info(`[image-composer] Composición renderizada: ${publicPath}`);
    return { success: true, path: publicPath };
  } catch (err: any) {
    logger.error('[image-composer] Error renderizando composición:', err.message);
    return { success: false, error: `Error renderizando composición: ${err.message}` };
  }
}

/**
 * @summary Render a single layer onto the canvas.
 *
 * @param ctx - Canvas 2D context.
 * @param layer - Typed layer to render.
 * @param canvasWidth - Canvas width.
 * @param canvasHeight - Canvas height.
 */
async function renderLayer(
  ctx: any,
  layer: CompositionLayer,
  canvasWidth: number,
  canvasHeight: number
) {
  switch (layer.type) {
    case 'text': {
      const fontSize = Math.max(8, layer.fontSize || 32);
      const fontFamily = layer.fontFamily || 'sans-serif';
      const weight = layer.bold ? 'bold' : 'normal';
      ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
      ctx.fillStyle = layer.color || '#ffffff';
      ctx.textBaseline = 'top';
      const opacity = layer.opacity === undefined ? 1 : Math.max(0, Math.min(1, layer.opacity));
      withOpacity(ctx, opacity, () => {
        ctx.fillText(String(layer.text || ''), layer.x || 0, layer.y || 0);
      });
      break;
    }
    case 'image': {
      const srcPath = resolvePublicPath(layer.src);
      if (!existsSync(srcPath)) {
        logger.warn('[image-composer] Imagen de capa no encontrada:', layer.src);
        break;
      }
      const img = await Canvas.loadImage(srcPath);
      const opacity = layer.opacity === undefined ? 1 : Math.max(0, Math.min(1, layer.opacity));
      const w = layer.width ?? img.width;
      const h = layer.height ?? img.height;
      withOpacity(ctx, opacity, () => {
        ctx.drawImage(img, layer.x || 0, layer.y || 0, w, h);
      });
      break;
    }
    case 'shape': {
      const color = layer.color || '#000000';
      const opacity = layer.opacity === undefined ? 0.5 : Math.max(0, Math.min(1, layer.opacity));
      ctx.fillStyle = color;
      withOpacity(ctx, opacity, () => {
        if (layer.shape === 'ellipse') {
          ctx.beginPath();
          ctx.ellipse(
            (layer.x || 0) + (layer.width || 0) / 2,
            (layer.y || 0) + (layer.height || 0) / 2,
            (layer.width || 0) / 2,
            (layer.height || 0) / 2,
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
        } else {
          ctx.fillRect(layer.x || 0, layer.y || 0, layer.width || 0, layer.height || 0);
        }
      });
      break;
    }
  }
}

/**
 * @summary Public helper to resolve a layer image source to an absolute path.
 *
 * @param src - Layer source path.
 * @returns Absolute filesystem path.
 */
export function resolveLayerSrcToPublicPath(src: string): string {
  return resolvePublicPath(src);
}

/**
 * @summary Normalize a raw layer object into a typed `CompositionLayer`.
 * @description Coerces numeric fields, applies defaults and validates shape
 * names. Returns `null` for unsupported layer types.
 *
 * @param layer - Raw layer object (e.g. from a form or API payload).
 * @returns Normalized layer or `null`.
 */
export function normalizeLayer(layer: any): CompositionLayer | null {
  if (!layer || !layer.type) return null;
  switch (layer.type) {
    case 'text':
      return {
        type: 'text',
        text: String(layer.text || ''),
        x: Number(layer.x) || 0,
        y: Number(layer.y) || 0,
        fontSize: Number(layer.fontSize) || 32,
        color: String(layer.color || '#ffffff'),
        fontFamily: String(layer.fontFamily || 'sans-serif'),
        bold: !!layer.bold,
        opacity: layer.opacity === undefined ? 1 : Math.max(0, Math.min(1, Number(layer.opacity) || 0)),
      };
    case 'image':
      return {
        type: 'image',
        src: String(layer.src || ''),
        x: Number(layer.x) || 0,
        y: Number(layer.y) || 0,
        width: layer.width === undefined ? undefined : Number(layer.width),
        height: layer.height === undefined ? undefined : Number(layer.height),
        opacity: layer.opacity === undefined ? 1 : Math.max(0, Math.min(1, Number(layer.opacity) || 0)),
      };
    case 'shape':
      return {
        type: 'shape',
        shape: layer.shape === 'ellipse' ? 'ellipse' : 'rectangle',
        x: Number(layer.x) || 0,
        y: Number(layer.y) || 0,
        width: Number(layer.width) || 100,
        height: Number(layer.height) || 100,
        color: String(layer.color || '#000000'),
        opacity: layer.opacity === undefined ? 0.5 : Math.max(0, Math.min(1, Number(layer.opacity) || 0)),
      };
    default:
      return null;
  }
}
