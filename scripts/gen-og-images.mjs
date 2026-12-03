#!/usr/bin/env node
/**
 * gen-og-images.mjs - Generate per-service Open Graph images (1200x630 JPEG)
 * from the AI-generated brand shots in ~/grafica, into public/og/<slug>.jpg.
 *
 * Idempotent: rewrites outputs on every run. Usage:
 *   node scripts/gen-og-images.mjs
 */
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const GRAFICA = '/home/claude/grafica';
const OUT = path.resolve(process.cwd(), 'public/og');
const W = 1200;
const H = 630;

/** slug -> [source file, alt text] */
const MAP = {
  'fibra-optica-salta': ['Cómo trabajamos Implementación (datacenter cabling).png', 'Tendido y empalmes de fibra óptica en Salta'],
  'internet-dedicado-salta': ['Hero serviciosempresas (technician on pole, golden hour).png', 'Técnico de Comway en infraestructura de red, Salta'],
  'internet-dedicado-jujuy': ['Hero serviciosempresas (technician on pole, golden hour).png', 'Internet dedicado empresarial en Jujuy'],
  'redes-empresariales-salta': ['NOC monitoring (Argentina map dashboard).png', 'Monitoreo NOC de redes empresariales'],
  'wifi-empresarial-salta': ['Cómo trabajamos Diagnóstico (engineers reviewing diagram).png', 'Ingenieros de Comway diseñando redes WiFi empresariales'],
  'camaras-seguridad-salta': ['Smart security camera.png', 'Cámara de seguridad inteligente instalada por Comway'],
  'automatizacion-salta': ['Process automation (gears + flow).png', 'Automatización de procesos industriales en Salta'],
  'domotica-salta': ['Smart home exterior at twilight.png', 'Domótica y hogar inteligente al atardecer'],
  'iot-industrial-salta': ['Predictive analytics 3D dashboard.png', 'Dashboard IoT industrial con analítica predictiva'],
  'ia': ['Hero aria (Argentine executive + AI dashboards.png', 'Ejecutiva argentina con dashboards de IA de Comway'],
  'contacto': ['Comway team group portrait.png', 'Equipo de Comway en Salta'],
  'nosotros': ['Comway team group portrait.png', 'Equipo de Comway en Salta'],
};

await mkdir(OUT, { recursive: true });

let ok = 0;
for (const [slug, [src, alt]] of Object.entries(MAP)) {
  const input = path.join(GRAFICA, src);
  const output = path.join(OUT, `${slug}.jpg`);
  try {
    // cover-crop to 1200x630, then a subtle bottom gradient for legibility
    const base = await sharp(input)
      .resize(W, H, { fit: 'cover', position: 'attention' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    await sharp(base).toFile(output);
    console.log(`ok  ${slug}.jpg  <- ${src}`);
    ok++;
  } catch (err) {
    console.error(`FAIL ${slug}: ${err.message} (${input})`);
  }
}
console.log(`\n${ok}/${Object.keys(MAP).length} generated -> ${OUT}`);
