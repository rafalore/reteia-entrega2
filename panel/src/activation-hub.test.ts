/*
 * activation-hub.test.ts - Tests del Centro de activación (CW-130, PARITY).
 *
 * Cubre src/activation-hub.ts, la instancia propia del panel del Activation
 * Hub del contrato PARITY:
 *
 *   1. TODAS las secciones complementarias están OFF por default (data {}).
 *   2. El estado se deriva honestamente de los marcadores extra_*
 *      (todas sus formas verdaderas encienden la sección).
 *   3. Patrón `_NO_TOGGLE`: cada fila lleva data-no-toggle="true" y NO hay
 *      ningún switch/input en la página; la única acción es el deep-link
 *      "Configurar" al wizard propio de la sección.
 *   4. Los deep-links apuntan a los hrefs canónicos de ONBOARDING_EXTRAS.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect } from 'bun:test';
import { activationSections, renderActivationHubPage } from './activation-hub';
import { ONBOARDING_EXTRAS } from './wizards/onboarding';

const USER = { username: 'admin', role: 'owner' };

describe('activationSections (CW-130)', () => {
  it('lists every complementary section from ONBOARDING_EXTRAS', () => {
    const sections = activationSections({});
    expect(sections.map((s) => s.id)).toEqual(ONBOARDING_EXTRAS.map((e) => e.id));
    expect(sections.map((s) => s.label)).toEqual(ONBOARDING_EXTRAS.map((e) => e.label));
  });

  it('every section is OFF by default (empty progress data)', () => {
    const sections = activationSections({});
    for (const s of sections) {
      expect(s.state, `${s.id} must start OFF`).toBe('off');
    }
  });

  it('state derives honestly from every truthy marker form', () => {
    const sections = activationSections({ extra_redes: true, extra_ads: '1', extra_email: 1, extra_crm: 'true' });
    expect(sections.map((s) => s.state)).toEqual(['on', 'on', 'on', 'on']);
  });

  it('non-truthy markers and missing keys stay OFF', () => {
    const sections = activationSections({ extra_redes: false, extra_ads: '0', extra_email: 0, extra_crm: 'yes' });
    for (const s of sections) {
      expect(s.state, `${s.id} must stay OFF`).toBe('off');
    }
  });

  it('each section carries its Configurar deep-link to its own wizard', () => {
    const sections = activationSections({});
    for (const s of sections) {
      expect(s.href.startsWith('/admin/'), `${s.id} href must be an internal deep-link`).toBe(true);
      expect(s.cta.toLowerCase().startsWith('configurar') || s.cta.toLowerCase().startsWith('conectar'), `${s.id} cta`).toBe(true);
    }
    expect(sections.map((s) => s.href)).toEqual(ONBOARDING_EXTRAS.map((e) => e.href));
  });
});

describe('renderActivationHubPage (CW-130)', () => {
  it('renders one _NO_TOGGLE row per section, all OFF by default', () => {
    const html = renderActivationHubPage(USER, {});
    const rowCount = (html.match(/data-no-toggle="true"/g) || []).length;
    expect(rowCount).toBe(ONBOARDING_EXTRAS.length);
    expect(html.includes('data-section-state="on"')).toBe(false);
    for (const e of ONBOARDING_EXTRAS) {
      expect(html.includes(`data-section-id="${e.id}"`), `row for ${e.id}`).toBe(true);
    }
  });

  it('never renders a toggle switch (no checkbox/radio/switch inputs)', () => {
    const html = renderActivationHubPage(USER, { extra_redes: true, extra_ads: true, extra_email: true, extra_crm: true });
    // the shared shell CSS mentions input[type="checkbox"] — assert no real inputs
    expect(html.includes('<input type="checkbox"')).toBe(false);
    expect(html.includes('<input type="radio"')).toBe(false);
    expect(html.includes('role="switch"')).toBe(false);
  });

  it('marks activated sections as on with the same _NO_TOGGLE pattern', () => {
    const html = renderActivationHubPage(USER, { extra_crm: true });
    expect(html.includes('data-section-id="crm" data-section-state="on"')).toBe(true);
    expect(html.includes('data-section-id="ads" data-section-state="off"')).toBe(true);
    // still no toggle appears for the ON section: state is read-only
    expect(html.includes('<input type="checkbox"')).toBe(false);
  });

  it('links each Configurar CTA to the canonical wizard href', () => {
    const html = renderActivationHubPage(USER, {});
    for (const e of ONBOARDING_EXTRAS) {
      expect(html.includes(`href="${e.href}"`), `deep-link to ${e.href}`).toBe(true);
    }
  });

  it('links back to the First-Run wizard for the extras step', () => {
    const html = renderActivationHubPage(USER, {});
    expect(html.includes('href="/admin/onboarding"')).toBe(true);
  });
});
