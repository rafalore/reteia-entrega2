/**
 * content-studio-repo-techniques.test.ts - Técnicas portadas del repositorio
 * instagram-agent-skill al Content Studio.
 *
 * Cubre:
 *  - HOOK_FORMULAS: 26 fórmulas de gancho (ids 1-26 únicos, campos completos)
 *    inyectadas en el system del playbook "hooks" y referenciadas en "reels".
 *  - REEL_BEATS_RULES: estructura de beats presente en "guiones" y "reels".
 *  - PROFILE_RUBRIC: 12 ítems que suman 100 puntos, inyectada en "perfil".
 *  - COVERED_BY_FEATURES: las 13 skills del repo mapeadas a playbooks/features.
 *  - Enriquecientos puntuales: triage de respuestas, 9 tipos de comentario,
 *    métricas de análisis, Job A/Job B de captions, señal outlier.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import {
  CONTENT_STUDIO_SKILLS,
  HOOK_FORMULAS,
  PROFILE_RUBRIC,
  PROFILE_RUBRIC_TOTAL,
  COVERED_BY_FEATURES,
  getContentStudioSkill,
} from './content-studio';

describe('content-studio: técnicas del repo (hooks.json)', () => {
  it('expone 26 fórmulas de gancho con ids 1-26 únicos', () => {
    expect(HOOK_FORMULAS.length).toBe(26);
    expect(HOOK_FORMULAS.map(f => f.id)).toEqual(Array.from({ length: 26 }, (_, i) => i + 1));
    const nombres = HOOK_FORMULAS.map(f => f.nombre);
    expect(new Set(nombres).size).toBe(26);
  });

  it('cada fórmula tiene plantilla, enPantalla, sirvePara y trampa', () => {
    for (const f of HOOK_FORMULAS) {
      expect(f.plantilla.length).toBeGreaterThan(0);
      expect(f.enPantalla.length).toBeGreaterThan(0);
      expect(f.sirvePara.length).toBeGreaterThan(0);
      expect(f.trampa.length).toBeGreaterThan(0);
    }
  });

  it('el playbook hooks inyecta las 26 fórmulas en su system prompt', () => {
    const hooks = getContentStudioSkill('hooks')!;
    for (const f of HOOK_FORMULAS) {
      expect(hooks.system).toContain(f.nombre);
      expect(hooks.system).toContain(f.plantilla);
    }
  });

  it('hooks y reels separan gancho hablado de texto en pantalla (reglas de beats)', () => {
    const hooks = getContentStudioSkill('hooks')!;
    expect(hooks.system).toContain('6 palabras o menos');
    const guiones = getContentStudioSkill('guiones')!;
    expect(guiones.system).toContain('0:00-0:02');
    expect(guiones.system).toContain('CTA');
    const reels = getContentStudioSkill('reels')!;
    expect(reels.system).toContain('0:00-0:02');
    expect(reels.system).toContain('26');
  });
});

describe('content-studio: técnicas del repo (rubric.json)', () => {
  it('la rúbrica tiene 12 ítems que suman 100 puntos', () => {
    expect(PROFILE_RUBRIC.length).toBe(12);
    const total = PROFILE_RUBRIC.reduce((acc, r) => acc + r.puntos, 0);
    expect(total).toBe(PROFILE_RUBRIC_TOTAL);
    expect(PROFILE_RUBRIC_TOTAL).toBe(100);
    const ids = PROFILE_RUBRIC.map(r => r.id);
    expect(new Set(ids).size).toBe(12);
    for (const r of PROFILE_RUBRIC) {
      expect(r.criterio.length).toBeGreaterThan(0);
      expect(r.fallaComun.length).toBeGreaterThan(0);
    }
  });

  it('el playbook perfil inyecta los 12 ítems de la rúbrica en su system prompt', () => {
    const perfil = getContentStudioSkill('perfil')!;
    expect(perfil.system).toContain('RÚBRICA');
    for (const r of PROFILE_RUBRIC) {
      expect(perfil.system).toContain(r.id);
    }
  });

  it('los ítems de mayor peso son name_field, bio_first_line y pinned_three', () => {
    const top = [...PROFILE_RUBRIC].sort((a, b) => b.puntos - a.puntos).slice(0, 3);
    expect(top.map(r => r.id).sort()).toEqual(['bio_first_line', 'name_field', 'pinned_three']);
  });
});

describe('content-studio: técnicas del repo (mapeo de cobertura)', () => {
  it('COVERED_BY_FEATURES mapea las 13 skills del repo', () => {
    expect(Object.keys(COVERED_BY_FEATURES).sort()).toEqual([
      'ig-audit', 'ig-caption', 'ig-carousel', 'ig-comment', 'ig-dm', 'ig-human',
      'ig-plan', 'ig-profile', 'ig-reel', 'ig-reply', 'ig-repurpose', 'ig-story', 'ig-viral',
    ]);
  });

  it('los 13 playbooks siguen intactos tras los enriquecimientos', () => {
    expect(CONTENT_STUDIO_SKILLS.length).toBe(13);
  });
});

describe('content-studio: enriquecimientos puntuales por playbook', () => {
  it('comentarios trae los 9 tipos de comentario de valor', () => {
    const skill = getContentStudioSkill('comentarios')!;
    expect(skill.system).toContain('9 tipos');
    expect(skill.system).toContain('Dato que falta');
    expect(skill.system).toContain('One-liner');
    expect(skill.system).toContain('NUNCA pitch');
  });

  it('respuestas trae el triage y el límite de automatización de DMs', () => {
    const skill = getContentStudioSkill('respuestas')!;
    for (const tag of ['KEYWORD', 'LEAD', 'SUBSTANCE', 'QUESTION', 'SUPPORT', 'NOISE']) {
      expect(skill.system).toContain(tag);
    }
    expect(skill.system.toLowerCase()).toContain('manychat');
  });

  it('analisis trae las métricas de diagnóstico del repo', () => {
    const skill = getContentStudioSkill('analisis')!;
    expect(skill.system).toContain('Outlier multiple');
    expect(skill.system).toContain('Retencion a los 3s');
    expect(skill.system).toContain('Envios/alcance');
    expect(skill.system).toContain('Follows/alcance');
    expect(skill.system).toContain('problema de PERFIL');
    expect(skill.system).toContain('problema de GANCHO');
  });

  it('feed trae Job A/Job B y las reglas de carrusel', () => {
    const skill = getContentStudioSkill('feed')!;
    expect(skill.system).toContain('JOB A');
    expect(skill.system).toContain('JOB B');
    expect(skill.system).toContain('125 caracteres');
    expect(skill.system).toContain('6-10 slides');
    expect(skill.system).toContain('6 palabras o menos');
  });

  it('viralidad e ideas traen la señal outlier y la escala 10x', () => {
    expect(getContentStudioSkill('viralidad')!.system).toContain('3x');
    expect(getContentStudioSkill('viralidad')!.system).toContain('FORMULA');
    expect(getContentStudioSkill('ideas')!.system).toContain('3x');
    expect(getContentStudioSkill('ideas')!.system).toContain('repurpose');
    expect(getContentStudioSkill('tendencias')!.system).toContain('3x');
  });

  it('comunidad trae el anti-slop y el límite de automatización', () => {
    const skill = getContentStudioSkill('comunidad')!;
    expect(skill.system).toContain('Anti-slop');
    expect(skill.system).toContain('era digital');
    expect(skill.system.toLowerCase()).toContain('manychat');
  });

  it('calendario trae el ritmo 4-5 posts con al menos 3 Reels', () => {
    const skill = getContentStudioSkill('calendario')!;
    expect(skill.system).toContain('4-5 posts');
    expect(skill.system).toContain('3 Reels');
    expect(skill.system).toContain('PRUEBA');
  });
});
