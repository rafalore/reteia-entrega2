/**
 * @file help.test.ts
 * @description Tests del catálogo de ayuda en pantalla (src/help.ts):
 *   cobertura del hub de configuración (las 14 categorías tienen topic),
 *   integridad de referencias (related / CONTEXTUAL_HELP / CONFIG_HUB_HELP),
 *   checks básicos de calidad didáctica y de cero georreferenciación.
 * @author Agente K — Cowork nocturno Reteia
 * @date 2026-10-21
 */
import { describe, it, expect } from 'bun:test';
import {
  HELP_TOPICS,
  HELP_CHECKLISTS,
  CONTEXTUAL_HELP,
  CONFIG_HUB_HELP,
  OFFICIAL_DOC_LINKS,
  getHelpTopic,
  getHelpTopicsByCategory,
  getHelpChecklist,
} from './help';

const HUB_IDS = ['ia', 'marca', 'email', 'multimedia', 'publicacion', 'sitios', 'usuarios', 'asistentes', 'backups', 'modulos', 'seguridad', 'sistema', 'analitica', 'cumplimiento'];

// Terms that must never appear in user-facing help copy (company geolocation).
// Matched as whole words (e.g. "resaltadas" must not trip on "salta").
const GEO_TERMS = ['salta', 'argentina', 'paraguay', 'buenos aires', 'ar/py'];
const GEO_RE = new RegExp(`(?<![a-zñ])(${GEO_TERMS.map(t => t.replace('/', '\\/')).join('|')})(?![a-zñ])`, 'i');

function allVisibleText(): string[] {
  const texts: string[] = [];
  for (const t of HELP_TOPICS) {
    texts.push(t.id, t.title, t.category, t.content, ...(t.steps || []), ...(t.related || []));
    for (const l of t.links || []) texts.push(l.label, l.url, l.hint || '');
  }
  for (const c of HELP_CHECKLISTS) {
    texts.push(c.key, c.title, ...c.items.map(i => i.key + ' ' + i.label + ' ' + (i.actionUrl || '')));
  }
  return texts;
}

describe('HELP_TOPICS - integridad', () => {
  it('ids únicos', () => {
    const ids = HELP_TOPICS.map(t => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('cada topic tiene título, contenido y al menos un paso (formato didáctico)', () => {
    for (const t of HELP_TOPICS) {
      expect(t.title.trim().length).toBeGreaterThan(0);
      expect(t.content.trim().length).toBeGreaterThan(20);
      expect(t.steps && t.steps.length).toBeGreaterThanOrEqual(2);
      for (const s of t.steps || []) expect(s.trim().length).toBeGreaterThan(0);
    }
  });

  it('related apuntan a topics existentes', () => {
    const ids = new Set(HELP_TOPICS.map(t => t.id));
    for (const t of HELP_TOPICS) {
      for (const r of t.related || []) {
        expect(ids.has(r), `${t.id} related -> ${r}`).toBe(true);
      }
    }
  });

  it('getHelpTopic resuelve por id y devuelve undefined para ids inexistentes', () => {
    expect(getHelpTopic('brand')?.id).toBe('brand');
    expect(getHelpTopic('no-existe')).toBeUndefined();
  });

  it('getHelpTopicsByCategory agrupa todos los topics', () => {
    const grouped = getHelpTopicsByCategory();
    expect(Object.values(grouped).reduce((n, arr) => n + arr.length, 0)).toBe(HELP_TOPICS.length);
  });

  it('cero georreferenciación en todo el texto visible', () => {
    for (const text of allVisibleText()) {
      expect(GEO_RE.test(text), `término geo en: ${text}`).toBe(false);
    }
  });
});

describe('CONFIG_HUB_HELP - cobertura del hub de configuración', () => {
  it('tiene una entrada por cada una de las 14 categorías del hub', () => {
    expect(Object.keys(CONFIG_HUB_HELP).sort()).toEqual([...HUB_IDS].sort());
  });

  it('cada categoría resuelve a un topic de ayuda existente', () => {
    for (const hubId of HUB_IDS) {
      const topicId = CONFIG_HUB_HELP[hubId];
      expect(topicId, `hub "${hubId}" sin topic`).toBeTruthy();
      expect(getHelpTopic(topicId), `hub "${hubId}" -> topic "${topicId}" inexistente`).toBeTruthy();
    }
  });
});

describe('CONTEXTUAL_HELP - integridad', () => {
  it('todos los valores resuelven a topics existentes', () => {
    const ids = new Set(HELP_TOPICS.map(t => t.id));
    for (const [route, topicId] of Object.entries(CONTEXTUAL_HELP)) {
      expect(ids.has(topicId), `${route} -> ${topicId}`).toBe(true);
    }
  });
});

describe('HELP_CHECKLISTS - integridad', () => {
  it('keys únicos y getHelpChecklist resuelve', () => {
    const keys = HELP_CHECKLISTS.map(c => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(getHelpChecklist(k)?.key).toBe(k);
    expect(getHelpChecklist('no-existe')).toBeUndefined();
  });

  it('actionUrl internos del panel, sin duplicados por checklist', () => {
    for (const c of HELP_CHECKLISTS) {
      const itemKeys = c.items.map(i => i.key);
      expect(new Set(itemKeys).size).toBe(itemKeys.length);
      for (const i of c.items) {
        if (i.actionUrl) expect(i.actionUrl.startsWith('/admin/')).toBe(true);
      }
    }
  });
});

describe('enlaces-oficiales (CW-199) - links a documentación oficial', () => {
  it('el topic consolidado existe en la categoría Configuración', () => {
    const topic = getHelpTopic('enlaces-oficiales');
    expect(topic).toBeDefined();
    expect(topic!.category).toBe('Configuración');
    expect(topic!.links?.length).toBe(OFFICIAL_DOC_LINKS.length);
    // El topic se genera desde la lista central de enlaces.
    expect(topic!.links).toEqual(OFFICIAL_DOC_LINKS.map(l => ({ label: l.integration, url: l.url, hint: l.purpose })));
  });

  it('incluye la instrucción en lenguaje simple para no técnicos', () => {
    const topic = getHelpTopic('enlaces-oficiales')!;
    const allText = [topic.content, ...(topic.steps || [])].join(' ').toLowerCase();
    expect(allText).toContain('abrí el enlace oficial');
    expect(allText).toContain('pegala');
  });

  it('cada entrada tiene URL https oficial, integración y propósito', () => {
    expect(OFFICIAL_DOC_LINKS.length).toBeGreaterThanOrEqual(8);
    const urls = new Set<string>();
    for (const l of OFFICIAL_DOC_LINKS) {
      expect(l.url.startsWith('https://'), `${l.integration}: url no https`).toBe(true);
      expect(l.integration.trim().length, 'integration vacía').toBeGreaterThan(0);
      expect(l.purpose.trim().length, `${l.integration}: purpose vacío`).toBeGreaterThan(0);
      expect(urls.has(l.url), `${l.integration}: url duplicada ${l.url}`).toBe(false);
      urls.add(l.url);
    }
  });

  it('las URLs principales de cada familia de integración están presentes', () => {
    const allUrls = OFFICIAL_DOC_LINKS.map(l => l.url).join(' ');
    const expected = [
      // LLM
      'https://ollama.com/download',
      'https://platform.openai.com/api-keys',
      'https://openrouter.ai/keys',
      'https://console.anthropic.com/settings/keys',
      'https://console.groq.com/keys',
      'https://aistudio.google.com/api-keys',
      'https://platform.deepseek.com/api_keys',
      'https://cloud.cerebras.ai/',
      // Canales sociales
      'https://developers.facebook.com/apps/',
      'https://www.linkedin.com/developers/apps',
      'https://developer.x.com/en/portal/projects-and-apps',
      'https://developers.tiktok.com/',
      'https://developers.pinterest.com/apps/',
      'https://bsky.app/settings/app-passwords',
      'https://console.cloud.google.com/',
      // Email
      'https://app.envialosimple.com',
      // Ads
      'https://business.facebook.com/settings/',
      // Otros
      'https://developer.wordpress.org/rest-api/',
      'https://modelcontextprotocol.io/',
    ];
    for (const url of expected) {
      expect(allUrls, `falta ${url}`).toContain(url);
    }
  });
});
