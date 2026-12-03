/**
 * equipo-accesos.test.ts - Wizard de recorrido por equipo, seguridad y cumplimiento.
 *
 * Cubre: id/título/descripción/icono, los 4 pasos (equipo, seguridad,
 * cumplimiento, finalizar), que las rutas linkeadas existen en los archivos
 * de rutas reales (src/index.ts y src/gdpr-routes.ts), que las guías citadas
 * existen en docs/guides/, el tutorial embebido de cada paso y el contrato de
 * save (sin features togglables: applyEquipoSave devuelve lista vacía y no
 * toca feature_overrides).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterEach } from 'bun:test';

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
import { renderStepBody, type WizardStepContext } from '../wizard-framework';
import { clearFeatureOverrides, getFeatureOverride, listFeatureOverrides } from '../db';
import { equipoAccesosWizard, applyEquipoSave } from './equipo-accesos';

const ROUTE_SOURCES = ['index.ts', 'gdpr-routes.ts'];

const EXPECTED_ROUTES = [
  '/admin/users',
  '/admin/security',
  '/admin/security/events',
  '/admin/security/scan',
  '/admin/gdpr',
];

const EXPECTED_GUIDES = ['USERS_AND_ROLES.md', 'SECURITY.md', 'GDPR_LGPD.md'];

let routeSource = '';

beforeAll(() => {
  routeSource = ROUTE_SOURCES.map((f) => readFileSync(join(import.meta.dir, '..', f), 'utf8')).join('\n');
});

afterEach(() => {
  clearFeatureOverrides();
});

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = equipoAccesosWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: equipoAccesosWizard.id,
    stepIndex,
    totalSteps: equipoAccesosWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(equipoAccesosWizard.steps[stepIndex], ctx);
}

describe('equipo-accesos wizard (equipo, seguridad y cumplimiento)', () => {
  it('tiene id, título, descripción, icono y doneUrl', () => {
    expect(equipoAccesosWizard.id).toBe('equipo-accesos');
    expect(equipoAccesosWizard.title.trim().length).toBeGreaterThan(0);
    expect(equipoAccesosWizard.description.trim().length).toBeGreaterThan(0);
    expect(equipoAccesosWizard.icon).toContain('<svg');
    expect(equipoAccesosWizard.doneUrl).toBe('/admin/users');
  });

  it('tiene los pasos equipo, seguridad, cumplimiento y finalizar', () => {
    expect(equipoAccesosWizard.steps.map((s) => s.id)).toEqual(['equipo', 'seguridad', 'cumplimiento', 'finalizar']);
  });

  it('linkea rutas reales de usuarios, seguridad y gdpr', () => {
    for (const route of EXPECTED_ROUTES) {
      expect(routeSource, `ruta ${route} registrada`).toContain(`'${route}'`);
    }
    const html = ['equipo', 'seguridad', 'cumplimiento'].map((id) => renderStep(id)).join('\n');
    for (const route of EXPECTED_ROUTES) {
      expect(html, `link a ${route} renderizado`).toContain(`href="${route}"`);
    }
  });

  it('cita guías que existen en docs/guides/ y las linkea', () => {
    for (const guide of EXPECTED_GUIDES) {
      const path = join(import.meta.dir, '..', '..', 'docs', 'guides', guide);
      expect(existsSync(path), `docs/guides/${guide} existe`).toBe(true);
      expect(renderStep('equipo') + renderStep('seguridad') + renderStep('cumplimiento')).toContain(`/admin/docs/guides/${guide}`);
    }
  });

  it('embebe un tutorial corto por paso (details.credential-tutorial)', () => {
    for (const stepId of ['equipo', 'seguridad', 'cumplimiento']) {
      const html = renderStep(stepId);
      expect(html).toContain('class="credential-tutorial"');
      expect(html).toContain('Cómo usar esta sección');
    }
  });

  it('applyEquipoSave no persiste nada (área sin features togglables)', () => {
    const saved = applyEquipoSave({ cualquier_cosa: true, campaigns: true });
    expect(saved).toEqual([]);
    expect(listFeatureOverrides()).toEqual([]);
    expect(getFeatureOverride('campaigns')).toBeUndefined();
  });

  it('copy sin georreferencia ni sesgo vertical (voseo neutro)', () => {
    for (const step of equipoAccesosWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: equipoAccesosWizard.id,
        stepIndex: 0,
        totalSteps: equipoAccesosWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
