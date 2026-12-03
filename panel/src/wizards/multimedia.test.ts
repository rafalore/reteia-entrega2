/**
 * multimedia.test.ts - Wizard de configuración multimedia (imagen, video, audio).
 *
 * Cubre: id/título/descripción/icono/doneUrl, los 4 pasos (imagenes, videos,
 * audio, finalizar), los 2 features premium del contrato contra
 * MODULES_BY_FEATURE, los links de guía /admin/docs/guides/*, las rutas
 * linkeadas verificadas contra src/index.ts, la normalización de checkboxes
 * por parseStepFields, el tutorial embebido de cada paso y el comportamiento
 * de applyMultimediaSave (true/false → setFeatureOverride; ausencia = no
 * tocar).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderStepBody, parseStepFields, type WizardStepContext } from '../wizard-framework';
import { MODULES_BY_FEATURE } from '../modules';
import { clearFeatureOverrides, getFeatureOverride } from '../db';
import { multimediaWizard, MULTIMEDIA_FEATURES, applyMultimediaSave } from './multimedia';

const EXPECTED_FEATURES = ['ai_image_editor', 'video_generation'];

const EXPECTED_GUIDES = [
  'IMAGE_AI_SETUP.md',
  'GENERATE_IMAGE.md',
  'VIDEO_AI_SETUP.md',
  'GENERATE_VIDEO.md',
  'AUDIO_AI_SETUP.md',
];

const EXPECTED_ROUTES = [
  '/admin/image-configs',
  '/admin/generate-image',
  '/admin/image-editor',
  '/admin/video-configs',
  '/admin/video',
  '/admin/audio-configs',
];

let routeSource = '';

beforeAll(() => {
  routeSource = readFileSync(join(import.meta.dir, '..', 'index.ts'), 'utf8');
});

beforeEach(() => {
  clearFeatureOverrides();
});

afterEach(() => {
  clearFeatureOverrides();
});

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = multimediaWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: multimediaWizard.id,
    stepIndex,
    totalSteps: multimediaWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(multimediaWizard.steps[stepIndex], ctx);
}

describe('multimedia wizard (proveedores y funciones de IA)', () => {
  it('tiene id, título, descripción, icono y doneUrl', () => {
    expect(multimediaWizard.id).toBe('multimedia');
    expect(multimediaWizard.title.trim().length).toBeGreaterThan(0);
    expect(multimediaWizard.description.trim().length).toBeGreaterThan(0);
    expect(multimediaWizard.icon).toContain('<svg');
    expect(multimediaWizard.doneUrl).toBe('/admin/image-configs');
  });

  it('tiene los pasos imagenes, videos, audio y finalizar', () => {
    expect(multimediaWizard.steps.map((s) => s.id)).toEqual(['imagenes', 'videos', 'audio', 'finalizar']);
  });

  it('los features del contrato existen en MODULES_BY_FEATURE y son premium', () => {
    expect(MULTIMEDIA_FEATURES).toEqual(EXPECTED_FEATURES);
    for (const feature of EXPECTED_FEATURES) {
      const mod = MODULES_BY_FEATURE.get(feature);
      expect(mod, `feature ${feature} registrado`).toBeDefined();
      expect(mod!.premium, `${feature} premium`).toBe(true);
    }
  });

  it('declara fields checkbox en los pasos de toggles (contrato parseStepFields)', () => {
    const names = multimediaWizard.steps.flatMap((s) => s.fields?.map((f) => f.name) ?? []);
    expect([...names].sort()).toEqual([...EXPECTED_FEATURES].sort());
    for (const f of multimediaWizard.steps.flatMap((s) => s.fields ?? [])) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default: opt-in
      expect(f.help).toContain('premium');
    }
    const parsed = parseStepFields(multimediaWizard.steps[0].fields!, { ai_image_editor: '1' });
    expect(parsed.ai_image_editor).toBe(true);
  });

  it('el paso audio es informativo (sin toggle propio)', () => {
    const audio = multimediaWizard.steps.find((s) => s.id === 'audio');
    expect(audio?.fields).toBeUndefined();
    expect(renderStep('audio')).toContain('/admin/audio-configs');
  });

  it('cita guías que existen en docs/guides/ y las linkea', () => {
    const html = renderStep('imagenes') + renderStep('videos') + renderStep('audio');
    for (const guide of EXPECTED_GUIDES) {
      const path = join(import.meta.dir, '..', '..', 'docs', 'guides', guide);
      expect(existsSync(path), `docs/guides/${guide} existe`).toBe(true);
      expect(html).toContain(`/admin/docs/guides/${guide}`);
    }
  });

  it('linkea rutas reales verificadas en src/index.ts', () => {
    for (const route of EXPECTED_ROUTES) {
      expect(routeSource, `ruta ${route} registrada`).toContain(`'${route}'`);
    }
    const html = renderStep('imagenes') + renderStep('videos') + renderStep('audio');
    for (const route of EXPECTED_ROUTES) {
      expect(html, `link a ${route} renderizado`).toContain(`href="${route}"`);
    }
  });

  it('embebe un tutorial corto en cada paso', () => {
    for (const stepId of ['imagenes', 'videos', 'audio']) {
      const html = renderStep(stepId);
      expect(html).toContain('class="credential-tutorial"');
      expect(html).toContain('Cómo configurar');
    }
  });

  it('el paso finalizar resume activadas y apagadas según lo elegido', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { ai_image_editor: true, video_generation: true });
    expect(on).toContain('Funciones activadas');
    expect(on).not.toContain('Quedaron apagadas');
    expect(on).toContain('premium');
    const off = renderStep('finalizar', { ai_image_editor: false });
    expect(off).toContain('Quedaron apagadas');
    expect(off).not.toContain('Sin cambios');
  });

  it('applyMultimediaSave persiste true/false con setFeatureOverride', () => {
    const saved = applyMultimediaSave({ ai_image_editor: true, video_generation: false });
    expect(saved).toEqual(['ai_image_editor', 'video_generation']);
    expect(getFeatureOverride('ai_image_editor')).toBe(true);
    expect(getFeatureOverride('video_generation')).toBe(false);
  });

  it('applyMultimediaSave no toca features ausentes del body', () => {
    const saved = applyMultimediaSave({ video_generation: true });
    expect(saved).toEqual(['video_generation']);
    expect(getFeatureOverride('video_generation')).toBe(true);
    expect(getFeatureOverride('ai_image_editor')).toBeUndefined();
  });

  it('copy sin georreferencia ni sesgo vertical (voseo neutro)', () => {
    for (const step of multimediaWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: multimediaWizard.id,
        stepIndex: 0,
        totalSteps: multimediaWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
