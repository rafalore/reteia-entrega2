/**
 * uploads.ts - Subida de archivos desde el browser con límite estricto de tamaño.
 *
 * Regla del proyecto (owner): donde haya imágenes deben poder subirse desde el
 * browser, con un tamaño máximo que NO sature el servidor. Este módulo es la
 * única vía de escritura para uploads de imágenes:
 *
 *   - Tamaño máximo por archivo (saveUploadedFile: default 2MB, ajustable con
 *     PANEL_MAX_UPLOAD_MB; validateUpload: topes unificados por categoría).
 *   - Allowlist de extensiones por tipo de subida (nada de ejecutables ni HTML).
 *   - SVG sin código activo (rechaza <script>, handlers on* y javascript:).
 *   - Nombre de archivo saneado + sufijo único para no pisar archivos ajenos.
 *   - Escritura bajo panel/public/static/uploads/<kind>/ (servido por /static/*).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { resolve, join, basename } from 'path';

export const UPLOAD_KINDS = ['image', 'favicon', 'og'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

const ALLOWED_BY_KIND: Record<UploadKind, string[]> = {
  image: ['svg', 'png', 'webp', 'jpg', 'jpeg'],
  favicon: ['ico', 'png', 'svg', 'webp'],
  og: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
};

/** UploadError - Error de validación de subida con mensaje user-facing. */
export class UploadError extends Error {}

/**
 * maxUploadBytes - Tamaño máximo por archivo en bytes.
 * Lee PANEL_MAX_UPLOAD_MB del entorno (default 2MB). Valores inválidos caen
 * al default para nunca quedar sin tope.
 */
export function maxUploadBytes(): number {
  const mb = Number(process.env.PANEL_MAX_UPLOAD_MB || '2');
  if (!Number.isFinite(mb) || mb <= 0 || mb > 50) return 2 * 1024 * 1024;
  return Math.floor(mb * 1024 * 1024);
}

/**
 * ValidatedUploadKind - Categorías de archivo para la validación unificada.
 * Todos los puntos de subida del panel deben pasar por validateUpload para
 * que los topes y las allowlists vivan en un solo módulo (C2).
 */
export type ValidatedUploadKind = 'image' | 'video' | 'document' | 'knowledge';

/** Política de validación por categoría de subida. */
export interface UploadPolicy {
  /** Tope de tamaño en bytes. */
  maxBytes: number;
  /** Nombre legible de la categoría (va en los mensajes de error). */
  label: string;
  /** Extensiones permitidas (sin punto, en minúscula). */
  exts: string[];
  /** MIME types permitidos. */
  mimes: string[];
}

const BYTES_PER_MB = 1024 * 1024;

/**
 * UPLOAD_POLICIES - Topes y allowlists únicos para cada categoría.
 * image 5MB, video 50MB, document y knowledge 10MB.
 */
export const UPLOAD_POLICIES: Record<ValidatedUploadKind, UploadPolicy> = {
  image: {
    maxBytes: 5 * BYTES_PER_MB,
    label: 'imágenes',
    exts: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
    mimes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  },
  video: {
    maxBytes: 50 * BYTES_PER_MB,
    label: 'videos',
    exts: ['mp4', 'webm', 'mov'],
    mimes: ['video/mp4', 'video/webm', 'video/quicktime'],
  },
  document: {
    maxBytes: 10 * BYTES_PER_MB,
    label: 'documentos',
    exts: ['pdf', 'docx', 'xlsx', 'csv', 'txt', 'md'],
    mimes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'text/plain',
      'text/markdown',
    ],
  },
  knowledge: {
    maxBytes: 10 * BYTES_PER_MB,
    label: 'knowledge',
    exts: ['pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt', 'md'],
    mimes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
      'text/plain',
      'text/markdown',
    ],
  },
};

/** MIME genéricos que algunos browsers/clientes mandan sin mirar el archivo. */
const GENERIC_MIMES = new Set(['application/octet-stream', 'binary/octet-stream']);

/** formatUploadSize - Tamaño legible para mensajes de error (B / KB / MB). */
function formatUploadSize(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < BYTES_PER_MB) return `${(bytes / 1024).toFixed(1)} KB`;
  const mb = (bytes / BYTES_PER_MB).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${mb} MB`;
}

/**
 * validateUpload - Validación unificada de cualquier subida de archivos.
 * @description Única puerta de validación de tamaño y formato del panel:
 * chequea tamaño, extensión y MIME contra UPLOAD_POLICIES. Los mensajes de
 * error son user-facing, en español rioplatense, e incluyen el límite y el
 * tamaño recibido.
 * @param input - size en bytes, mime declarado y nombre original del archivo.
 * @param kind - Categoría de subida (define tope y allowlist).
 * @returns { ok: true } cuando pasa, o { ok: false, error } con el motivo.
 */
export function validateUpload(
  input: { size: number; mime: string; name: string },
  kind: ValidatedUploadKind,
): { ok: true } | { ok: false; error: string } {
  const policy = UPLOAD_POLICIES[kind];
  if (!policy) return { ok: false, error: 'Tipo de subida no permitido.' };

  const size = Number(input.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, error: 'El archivo está vacío.' };
  }
  if (size > policy.maxBytes) {
    return {
      ok: false,
      error: `El archivo pesa ${formatUploadSize(size)} y supera el máximo de ${formatUploadSize(policy.maxBytes)} para ${policy.label}.`,
    };
  }

  const ext = (basename(input.name || '').split('.').pop() || '').toLowerCase();
  if (!ext || !policy.exts.includes(ext)) {
    return {
      ok: false,
      error: `El formato .${ext || '?'} no está permitido para ${policy.label}. Usá: ${policy.exts.map((e) => '.' + e).join(', ')}.`,
    };
  }

  const mime = (input.mime || '').toLowerCase();
  if (mime && !GENERIC_MIMES.has(mime) && !policy.mimes.includes(mime)) {
    return {
      ok: false,
      error: `El tipo "${mime}" no está permitido para ${policy.label}. Usá: ${policy.exts.map((e) => '.' + e).join(', ')}.`,
    };
  }
  return { ok: true };
}

/**
 * uploadBaseDir - Directorio base donde se escriben los uploads.
 * panel/public durante desarrollo/servicio (mismo criterio que pwaPublicDir
 * de index.ts: ese directorio existe y es escribible en el servicio).
 */
export function uploadBaseDir(): string {
  return resolve(import.meta.dir, '../public');
}

/**
 * sanitizeBaseName - Reduce un nombre de archivo a un slug seguro [a-z0-9-].
 * @param name - Nombre original del archivo.
 * @returns Slug sin extensión, o cadena vacía si no queda nada usable.
 */
export function sanitizeBaseName(name: string): string {
  const base = basename(name).replace(/\.[^.]+$/, '');
  const slug = base
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug;
}

/**
 * saveUploadedFile - Valida y persiste un archivo subido desde el browser.
 *
 * @param file - Objeto File del request multipart.
 * @param kind - Tipo de subida (define allowlist y subdirectorio).
 * @param opts.baseDir - Override del directorio base (tests).
 * @param opts.maxBytes - Override del tamaño máximo (tests).
 * @returns Ruta pública servida por /static/uploads/<kind>/<archivo>.
 * @throws UploadError con mensaje en español cuando la validación falla.
 */
export async function saveUploadedFile(
  file: File,
  kind: UploadKind,
  opts: { baseDir?: string; maxBytes?: number } = {},
): Promise<string> {
  if (!UPLOAD_KINDS.includes(kind)) throw new UploadError('Tipo de subida no permitido.');

  const max = opts.maxBytes ?? maxUploadBytes();
  if (file.size > max) {
    throw new UploadError(`El archivo supera el máximo de ${Math.round(max / 1024 / 1024)}MB.`);
  }
  if (file.size === 0) throw new UploadError('El archivo está vacío.');

  const original = basename(file.name || 'archivo');
  const ext = (original.split('.').pop() || '').toLowerCase();
  const allowed = ALLOWED_BY_KIND[kind];
  if (!ext || !allowed.includes(ext)) {
    throw new UploadError(`Formato .${ext || '?'} no permitido. Usá: ${allowed.map((e) => '.' + e).join(', ')}.`);
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  // SVG: solo marcado estático, sin scripts ni handlers de eventos.
  if (ext === 'svg') {
    const text = buffer.toString('utf-8');
    if (/<script[\s>]/i.test(text) || /\son[a-z]+\s*=/i.test(text) || /javascript:/i.test(text)) {
      throw new UploadError('El SVG contiene código activo. Eliminá scripts y handlers on*.');
    }
  }

  const slug = sanitizeBaseName(original) || kind;
  const filename = `${slug}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const dir = join(opts.baseDir ?? uploadBaseDir(), 'static', 'uploads', kind);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, filename), buffer);
  return `/static/uploads/${kind}/${filename}`;
}
