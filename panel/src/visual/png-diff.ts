/**
 * png-diff.ts — Decodificación PNG mínima (sin dependencias nativas).
 *
 * @napi-rs/canvas 1.0.3 tiene roto el pipeline Image.src + drawImage
 * (pinta todo en blanco); por eso el diff se hace con un decoder propio
 * sobre node:zlib. Soporta colorType 2 (RGB) y 6 (RGBA), 8 bits,
 * sin entrelazado — el formato que emite Playwright.
 */

import { inflateSync } from 'node:zlib';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface DecodedPng {
  width: number;
  height: number;
  /** RGBA crudo, un byte por canal. */
  data: Uint8Array;
}

export function decodePng(buf: Buffer): DecodedPng {
  if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error('No es un PNG');
  let offset = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat: Buffer[] = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  if (bitDepth !== 8) throw new Error(`bitDepth ${bitDepth} no soportado`);
  if (colorType !== 2 && colorType !== 6) throw new Error(`colorType ${colorType} no soportado`);
  if (interlace !== 0) throw new Error('PNG entrelazado no soportado');

  const bpp = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = new Uint8Array(width * height * 4);

  // Un-filter por scanline
  let prev = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const line = Buffer.from(raw.subarray(pos, pos + stride));
    pos += stride;
    const recon = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? recon[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let val = line[x];
      switch (filter) {
        case 0: break;
        case 1: val = (val + a) & 0xff; break;
        case 2: val = (val + b) & 0xff; break;
        case 3: val = (val + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          val = (val + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
          break;
        }
        default: throw new Error(`filter ${filter} inválido`);
      }
      recon[x] = val;
    }
    for (let x = 0; x < width; x++) {
      const si = x * bpp, di = (y * width + x) * 4;
      const alpha = bpp === 4 ? recon[si + 3] : 255;
      out[di] = recon[si];
      out[di + 1] = recon[si + 1];
      out[di + 2] = recon[si + 2];
      out[di + 3] = alpha;
    }
    prev = recon;
  }
  return { width, height, data: out };
}

/** % de píxeles distintos (compara RGB sobre fondo blanco, tolerancia 16/canal). */
export function diffPercent(aPng: Buffer, bPng: Buffer): number {
  const a = decodePng(aPng);
  const b = decodePng(bPng);
  if (a.width !== b.width || a.height !== b.height) return 100;
  let diff = 0;
  const pixels = a.width * a.height;
  for (let i = 0; i < a.data.length; i += 4) {
    // Componer sobre blanco para neutralizar diferencias de alfa
    const ar = 255 + ((a.data[i] - 255) * a.data[i + 3]) / 255;
    const ag = 255 + ((a.data[i + 1] - 255) * a.data[i + 3]) / 255;
    const ab = 255 + ((a.data[i + 2] - 255) * a.data[i + 3]) / 255;
    const br = 255 + ((b.data[i] - 255) * b.data[i + 3]) / 255;
    const bg = 255 + ((b.data[i + 1] - 255) * b.data[i + 3]) / 255;
    const bb = 255 + ((b.data[i + 2] - 255) * b.data[i + 3]) / 255;
    if (Math.abs(ar - br) > 16 || Math.abs(ag - bg) > 16 || Math.abs(ab - bb) > 16) diff++;
  }
  return (diff / pixels) * 100;
}
