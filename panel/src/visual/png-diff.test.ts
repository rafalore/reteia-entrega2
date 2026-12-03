/**
 * png-diff.test.ts — Tests del decoder PNG propio (src/visual/png-diff.ts).
 *
 * Construye PNGs mínimos en memoria (encoder de juguete con CRC32) para
 * validar decode (dimensiones/píxeles) y diffPercent sin depender de
 * fixtures binarias ni librerías nativas (napi-rs/canvas está roto para
 * decode en 1.0.3 — ver comentario en png-diff.ts).
 */
import { describe, expect, test } from 'bun:test';
import { deflateSync } from 'node:zlib';
import { decodePng, diffPercent } from './png-diff';

// --- CRC32 (tabla estándar) ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  head.copy(out, 4);
  out.writeUInt32BE(crc32(head), 8 + data.length);
  return out;
}

/** PNG RGBA 8-bit mínimo a partir de filas de píxeles planas (filter 0). */
function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  if (rgba.length !== width * height * 4) throw new Error('rgba size mismatch');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter None
    Buffer.from(rgba.subarray(y * width * 4, (y + 1) * width * 4)).copy(raw, y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function solidPng(width: number, height: number, r: number, g: number, b: number, a = 255): Buffer {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a;
  }
  return encodePng(width, height, rgba);
}

describe('png-diff', () => {
  test('decodifica dimensiones y píxeles de un PNG RGBA', () => {
    const png = solidPng(3, 2, 10, 20, 30);
    const decoded = decodePng(png);
    expect(decoded.width).toBe(3);
    expect(decoded.height).toBe(2);
    expect(decoded.data.length).toBe(3 * 2 * 4);
    expect([decoded.data[0], decoded.data[1], decoded.data[2], decoded.data[3]]).toEqual([10, 20, 30, 255]);
    // último píxel igual al primero (sólido)
    const last = decoded.data.length - 4;
    expect([decoded.data[last], decoded.data[last + 1], decoded.data[last + 2], decoded.data[last + 3]]).toEqual([10, 20, 30, 255]);
  });

  test('rechaza bytes que no son PNG', () => {
    expect(() => decodePng(Buffer.from('no es png'))).toThrow();
  });

  test('diffPercent de una imagen contra sí misma = 0', () => {
    const png = solidPng(4, 4, 200, 100, 50);
    expect(diffPercent(png, png)).toBe(0);
  });

  test('diffPercent 100 cuando cambian las dimensiones', () => {
    expect(diffPercent(solidPng(4, 4, 0, 0, 0), solidPng(5, 4, 0, 0, 0))).toBe(100);
  });

  test('diffPercent detecta un píxel distinto de 4 (25%)', () => {
    const a = solidPng(2, 2, 0, 0, 0);
    const rgba = new Uint8Array(2 * 2 * 4);
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255; // fondo negro opaco
    rgba.set([255, 0, 0, 255]); // píxel (0,0) rojo
    const b = encodePng(2, 2, rgba);
    const diff = diffPercent(a, b);
    expect(diff).toBe(25);
  });

  test('diferencia dentro de la tolerancia (16/canal) = 0', () => {
    const a = solidPng(2, 2, 100, 100, 100);
    const b = solidPng(2, 2, 108, 108, 108); // delta 8 < 16
    expect(diffPercent(a, b)).toBe(0);
  });
});
