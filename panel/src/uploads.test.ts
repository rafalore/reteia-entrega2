/**
 * uploads.test.ts - Tests unitarios del módulo de subida de archivos (CW-167).
 *
 * Regla del owner: donde haya imágenes se pueden subir desde el browser con un
 * tamaño máximo que no sature el servidor. Estos tests cubren la validación
 * de tamaño, la allowlist de extensiones, el saneamiento de nombres y el
 * bloqueo de SVG con código activo.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  saveUploadedFile,
  UploadError,
  sanitizeBaseName,
  maxUploadBytes,
  UPLOAD_KINDS,
  UPLOAD_POLICIES,
  validateUpload,
} from './uploads';

let dirs: string[] = [];
function tmpBase(): string {
  const d = mkdtempSync(join(tmpdir(), 'uploads-test-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function makeFile(name: string, content: string | Uint8Array, type = 'image/png'): File {
  const body: BlobPart = typeof content === 'string' ? new TextEncoder().encode(content) : (content as Uint8Array<ArrayBuffer>);
  return new File([body], name, { type });
}

describe('sanitizeBaseName', () => {
  it('reduce nombres con mayúsculas, espacios y signos a un slug seguro', () => {
    expect(sanitizeBaseName('Mi Logo ÁÉ!.png')).toBe('mi-logo-ae');
    expect(sanitizeBaseName('logo_FINAL v2.svg')).toBe('logo-final-v2');
  });

  it('devuelve cadena vacía cuando no queda nada usable', () => {
    expect(sanitizeBaseName('!!!.png')).toBe('');
    expect(sanitizeBaseName('.png')).toBe('');
  });

  it('recorta a 60 caracteres', () => {
    expect(sanitizeBaseName('a'.repeat(100) + '.png').length).toBe(60);
  });
});

describe('maxUploadBytes', () => {
  it('default 2MB', () => {
    const prev = process.env.PANEL_MAX_UPLOAD_MB;
    delete process.env.PANEL_MAX_UPLOAD_MB;
    expect(maxUploadBytes()).toBe(2 * 1024 * 1024);
    if (prev !== undefined) process.env.PANEL_MAX_UPLOAD_MB = prev;
  });

  it('valores inválidos o excesivos caen al default', () => {
    const prev = process.env.PANEL_MAX_UPLOAD_MB;
    process.env.PANEL_MAX_UPLOAD_MB = 'abc';
    expect(maxUploadBytes()).toBe(2 * 1024 * 1024);
    process.env.PANEL_MAX_UPLOAD_MB = '500';
    expect(maxUploadBytes()).toBe(2 * 1024 * 1024);
    process.env.PANEL_MAX_UPLOAD_MB = '-1';
    expect(maxUploadBytes()).toBe(2 * 1024 * 1024);
    if (prev !== undefined) process.env.PANEL_MAX_UPLOAD_MB = prev;
    else delete process.env.PANEL_MAX_UPLOAD_MB;
  });

  it('respeta valores válidos', () => {
    const prev = process.env.PANEL_MAX_UPLOAD_MB;
    process.env.PANEL_MAX_UPLOAD_MB = '5';
    expect(maxUploadBytes()).toBe(5 * 1024 * 1024);
    if (prev !== undefined) process.env.PANEL_MAX_UPLOAD_MB = prev;
    else delete process.env.PANEL_MAX_UPLOAD_MB;
  });
});

describe('saveUploadedFile', () => {
  it('guarda un PNG válido y devuelve la ruta pública', async () => {
    const base = tmpBase();
    const path = await saveUploadedFile(makeFile('logo.png', new Uint8Array([1, 2, 3])), 'image', { baseDir: base });
    expect(path).toMatch(/^\/static\/uploads\/image\/logo-\d+-[a-z0-9]+\.png$/);
    expect(existsSync(join(base, path))).toBe(true);
  });

  it('rechaza extensiones fuera de la allowlist', async () => {
    const base = tmpBase();
    await expect(saveUploadedFile(makeFile('evil.php', '<?php ?>'), 'image', { baseDir: base }))
      .rejects.toThrow(UploadError);
    await expect(saveUploadedFile(makeFile('evil.exe', 'MZ'), 'image', { baseDir: base }))
      .rejects.toThrow(/no permitido/);
  });

  it('cada kind tiene su propia allowlist', async () => {
    const base = tmpBase();
    // .ico solo es válido en favicon; .jpg no está en favicon.
    await expect(saveUploadedFile(makeFile('favicon.ico', 'x', 'image/x-icon'), 'favicon', { baseDir: base }))
      .resolves.toMatch(/\.ico$/);
    await expect(saveUploadedFile(makeFile('favicon.jpg', 'x', 'image/jpeg'), 'favicon', { baseDir: base }))
      .rejects.toThrow(UploadError);
    // .jpg sí está en og.
    await expect(saveUploadedFile(makeFile('card.jpg', 'x', 'image/jpeg'), 'og', { baseDir: base }))
      .resolves.toMatch(/^\/static\/uploads\/og\//);
  });

  it('rechaza archivos que superan el máximo', async () => {
    const base = tmpBase();
    const big = new Uint8Array(1024);
    await expect(saveUploadedFile(makeFile('big.png', big), 'image', { baseDir: base, maxBytes: 10 }))
      .rejects.toThrow(/supera el máximo/);
  });

  it('rechaza archivos vacíos', async () => {
    const base = tmpBase();
    await expect(saveUploadedFile(makeFile('empty.png', new Uint8Array(0)), 'image', { baseDir: base }))
      .rejects.toThrow(/vacío/);
  });

  it('rechaza SVG con scripts, handlers on* o javascript:', async () => {
    const base = tmpBase();
    await expect(saveUploadedFile(makeFile('x.svg', '<svg><script>alert(1)</script></svg>', 'image/svg+xml'), 'image', { baseDir: base }))
      .rejects.toThrow(/código activo/);
    await expect(saveUploadedFile(makeFile('x.svg', '<svg onload="alert(1)"></svg>', 'image/svg+xml'), 'image', { baseDir: base }))
      .rejects.toThrow(/código activo/);
    await expect(saveUploadedFile(makeFile('x.svg', '<svg><a href="javascript:alert(1)">x</a></svg>', 'image/svg+xml'), 'image', { baseDir: base }))
      .rejects.toThrow(/código activo/);
  });

  it('acepta SVG estático limpio', async () => {
    const base = tmpBase();
    const path = await saveUploadedFile(
      makeFile('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>', 'image/svg+xml'),
      'image',
      { baseDir: base },
    );
    expect(path).toMatch(/\.svg$/);
    expect(existsSync(join(base, path))).toBe(true);
  });

  it('sanea el nombre de archivo y no pisa archivos existentes', async () => {
    const base = tmpBase();
    const p1 = await saveUploadedFile(makeFile('Mi Logo ÁÉ!.png', 'a'), 'image', { baseDir: base });
    const p2 = await saveUploadedFile(makeFile('Mi Logo ÁÉ!.png', 'b'), 'image', { baseDir: base });
    expect(p1).not.toBe(p2);
    const files = readdirSync(join(base, 'static', 'uploads', 'image'));
    expect(files).toHaveLength(2);
    for (const f of files) expect(f).toMatch(/^mi-logo-ae-\d+-[a-z0-9]+\.png$/);
  });

  it('rechaza un kind desconocido en runtime', async () => {
    const base = tmpBase();
    await expect(saveUploadedFile(makeFile('x.png', 'a'), 'exe' as any, { baseDir: base }))
      .rejects.toThrow(UploadError);
  });
});

describe('UPLOAD_KINDS', () => {
  it('expone los tipos de subida soportados', () => {
    expect([...UPLOAD_KINDS]).toEqual(['image', 'favicon', 'og']);
  });
});

describe('validateUpload', () => {
  const MB = 1024 * 1024;

  it('acepta una imagen dentro del límite de 5 MB', () => {
    expect(validateUpload({ size: 1024, mime: 'image/png', name: 'logo.png' }, 'image')).toEqual({ ok: true });
    expect(validateUpload({ size: 5 * MB, mime: 'image/jpeg', name: 'foto.JPG' }, 'image')).toEqual({ ok: true });
    expect(UPLOAD_POLICIES.image.maxBytes).toBe(5 * MB);
  });

  it('rechaza imágenes que superan 5 MB con el límite y el tamaño recibido', () => {
    const res = validateUpload({ size: 6 * MB, mime: 'image/png', name: 'big.png' }, 'image');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('5 MB');
      expect(res.error).toContain('6 MB');
    }
  });

  it('videos: tope de 50 MB y allowlist mp4/webm/mov', () => {
    expect(UPLOAD_POLICIES.video.maxBytes).toBe(50 * MB);
    expect(validateUpload({ size: 50 * MB, mime: 'video/mp4', name: 'clip.mp4' }, 'video')).toEqual({ ok: true });
    expect(validateUpload({ size: 50 * MB + 1, mime: 'video/mp4', name: 'clip.mp4' }, 'video').ok).toBe(false);
    const avi = validateUpload({ size: 1024, mime: 'video/x-msvideo', name: 'clip.avi' }, 'video');
    expect(avi.ok).toBe(false);
    if (!avi.ok) expect(avi.error).toContain('.mp4');
  });

  it('documentos: tope de 10 MB y allowlist pdf/docx/xlsx/csv/txt/md', () => {
    expect(UPLOAD_POLICIES.document.maxBytes).toBe(10 * MB);
    for (const name of ['guia.pdf', 'notas.docx', 'plan.xlsx', 'datos.csv', 'leeme.txt', 'doc.md']) {
      expect(validateUpload({ size: 1024, mime: 'application/octet-stream', name }, 'document').ok).toBe(true);
    }
    expect(validateUpload({ size: 10 * MB + 1, mime: 'application/pdf', name: 'guia.pdf' }, 'document').ok).toBe(false);
    const exe = validateUpload({ size: 1024, mime: 'application/x-msdownload', name: 'instalador.exe' }, 'document');
    expect(exe.ok).toBe(false);
    if (!exe.ok) expect(exe.error).toContain('.exe');
  });

  it('knowledge: tope de 10 MB y acepta xls legacy además de los documentos', () => {
    expect(UPLOAD_POLICIES.knowledge.maxBytes).toBe(10 * MB);
    expect(validateUpload({ size: 1024, mime: 'application/vnd.ms-excel', name: 'viejo.xls' }, 'knowledge')).toEqual({ ok: true });
    expect(validateUpload({ size: 1024, mime: 'application/pdf', name: 'guia.pdf' }, 'knowledge')).toEqual({ ok: true });
    expect(validateUpload({ size: 10 * MB + 1, mime: 'application/pdf', name: 'guia.pdf' }, 'knowledge').ok).toBe(false);
  });

  it('rechaza archivos vacíos', () => {
    expect(validateUpload({ size: 0, mime: 'image/png', name: 'x.png' }, 'image').ok).toBe(false);
  });

  it('rechaza MIME declarado fuera de la allowlist pero acepta los genéricos', () => {
    const bad = validateUpload({ size: 1024, mime: 'application/x-msdownload', name: 'foto.png' }, 'image');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('application/x-msdownload');
    expect(validateUpload({ size: 1024, mime: 'application/octet-stream', name: 'foto.png' }, 'image')).toEqual({ ok: true });
    expect(validateUpload({ size: 1024, mime: '', name: 'foto.png' }, 'image')).toEqual({ ok: true });
  });

  it('rechaza nombres sin extensión o con extensión desconocida', () => {
    expect(validateUpload({ size: 1024, mime: 'image/png', name: 'sin-extension' }, 'image').ok).toBe(false);
    expect(validateUpload({ size: 1024, mime: 'image/png', name: 'foto.bmp' }, 'image').ok).toBe(false);
  });
});

// kimi review (verified): POST /admin/upload/image must enforce RBAC, not just login.
describe('registerUploadRoutes RBAC', () => {
  it('passes content permissions to requireAuth', async () => {
    const { registerUploadRoutes } = await import('./upload-routes');
    const seen: string[][] = [];
    const fakeApp = { post: () => {} } as any;
    registerUploadRoutes(fakeApp, ((_h: any, ...perms: string[]) => { seen.push(perms); return () => {}; }) as any);
    expect(seen).toHaveLength(1);
    expect(seen[0].length).toBeGreaterThan(0);
    expect(seen[0]).toContain('assets.manage');
  });
});
