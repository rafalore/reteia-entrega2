/**
 * instagram-audience-insights-ui.test.ts - Exposición de insights de audiencia
 * de Instagram en la UI del panel (CW-187).
 *
 * Cubre la card "Audiencia" del detalle de cuenta (/admin/instagram/:id):
 *  - Sin datos persistidos: estado vacío honesto + botón para traerlos vía
 *    POST /admin/instagram/:id/insights/refresh.
 *  - Con datos: muestra fecha de actualización, mejores horarios (top 3 de
 *    online_followers) y segmentos de edad/género (top 5).
 *  - Cero georreferencia: el desglose por país (demographics.country) NUNCA se
 *    renderiza, aunque venga en los datos persistidos.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
}
if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
}

import { instagramAccountDetailPage } from './views';
import type { InstagramAudienceInsights } from './instagram';

const mockUser = { username: 'ig-insights-ui', role: 'admin' };

/**
 * baseAccount - Cuenta de Instagram mínima para renderizar el detalle.
 */
function baseAccount(metadata?: string) {
  return {
    id: 7,
    name: 'Cuenta test',
    instagram_id: 'ig_123',
    page_id: 'page_456',
    status: 'active',
    created_at: '2026-10-21T10:00:00Z',
    metadata: metadata ?? '{}',
  };
}

/**
 * insightsFixture - Insights persistidos con dos picos de audiencia en línea
 * (viernes 20:00 es el mayor) y desglose edad/género + país.
 */
function insightsFixture(): InstagramAudienceInsights {
  const onlineFollowers = new Array(168).fill(0);
  onlineFollowers[9] = 40;      // lunes 09:00
  onlineFollowers[24 + 18] = 70; // martes 18:00
  onlineFollowers[4 * 24 + 20] = 95; // viernes 20:00
  return {
    fetchedAt: '2026-10-21T12:00:00.000Z',
    onlineFollowers,
    demographics: {
      country: { AR: 100, UY: 50 }, // nunca debe renderizarse (regla de cero georreferencia)
      ageGender: { '25-34,F': 120, '25-34,M': 90, '35-44,F': 60, '18-24,M': 30 },
    },
  };
}

describe('CW-187 - Card de audiencia en el detalle de cuenta Instagram', () => {
  it('sin insights persistidos muestra estado vacío y botón de actualizar', () => {
    const html = instagramAccountDetailPage(mockUser, baseAccount());
    expect(html).toContain('Todavía no hay datos de audiencia');
    expect(html).toContain('/admin/instagram/7/insights/refresh');
    expect(html).toContain('Actualizar insights de audiencia');
  });

  it('con insights muestra fecha, mejores horarios y segmentos', () => {
    const metadata = JSON.stringify({ audienceInsights: insightsFixture() });
    const html = instagramAccountDetailPage(mockUser, baseAccount(metadata));
    expect(html).toContain('Datos actualizados');
    expect(html).toContain('Mejores horarios para publicar');
    expect(html).toContain('viernes 20:00');
    expect(html).toContain('martes 18:00');
    expect(html).toContain('lunes 09:00');
    // Top 3 de horarios: el viernes primero (mayor valor).
    expect(html.indexOf('viernes 20:00')).toBeLessThan(html.indexOf('martes 18:00'));
    expect(html).toContain('Segmentos de audiencia (edad/género)');
    expect(html).toContain('25-34,F');
    expect(html).toContain('/admin/instagram/7/insights/refresh');
  });

  it('NUNCA renderiza el desglose por país (cero georreferencia)', () => {
    const metadata = JSON.stringify({ audienceInsights: insightsFixture() });
    const html = instagramAccountDetailPage(mockUser, baseAccount(metadata));
    expect(html).not.toContain('>AR<');
    expect(html).not.toContain('>UY<');
    expect(html).not.toContain('País');
    expect(html).not.toContain('país:');
  });

  it('con insights vacíos (sin desglose usable) no rompe y avisa', () => {
    const metadata = JSON.stringify({ audienceInsights: { fetchedAt: '2026-10-21T12:00:00.000Z' } });
    const html = instagramAccountDetailPage(mockUser, baseAccount(metadata));
    expect(html).toContain('sin desglose usable');
    expect(html).toContain('/admin/instagram/7/insights/refresh');
  });

  it('metadata inválida no rompe el render', () => {
    const html = instagramAccountDetailPage(mockUser, baseAccount('{no-json'));
    expect(html).toContain('Todavía no hay datos de audiencia');
  });
});
