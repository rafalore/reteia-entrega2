/*
 * wizards-progress-indicator.test.ts - CW-177: indicador de progreso en el
 * índice de wizards (/admin/wizards).
 *
 * Cada tarjeta de wizard muestra su estado real de configuración:
 *   - sin fila en wizard_progress -> "Sin configurar" (gris)
 *   - completed                   -> "✓ Completo (100%)" (verde)
 *   - en curso                    -> "N% · En curso" (ambar, tope 99%)
 *
 * Corre contra la DB default del panel (mismo patron que launch-wizard-backend
 * test): crea un usuario de prueba con sesion, siembra progreso de dos
 * wizards (uno completo, uno parcial), verifica el HTML y limpia.
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

import { db, saveWizardProgress } from './db';
import { createUser, createSession, deleteUser } from './auth';
import { app } from './index';
import { allWizards } from './wizards';

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'; // base32 de ejemplo, evita el redirect a setup-2fa

let testUserId = 0;
let session = '';

describe('GET /admin/wizards (CW-177: indicador de progreso por tarjeta)', () => {
  beforeAll(async () => {
    const user = await createUser('cw177-wiz-progress', 'TestPass1234!!!', 'admin', undefined, true);
    testUserId = user.id;
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;

    // Siembra: 'brand' en curso (paso 0) y 'general' completo. El resto de los
    // wizards queda sin fila -> "Sin configurar".
    saveWizardProgress(testUserId, 'brand', 0, { cw177_seed: true });
    saveWizardProgress(testUserId, 'general', 1, { cw177_seed: true }, true);
  });

  afterAll(async () => {
    db.prepare('DELETE FROM wizard_progress WHERE user_id = ?').run(testUserId);
    await deleteUser(testUserId);
  });

  it('renderiza un estado por cada tarjeta de wizard', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/wizards', {
      headers: { Cookie: `session=${session}` },
    }));
    expect(res.status).toBe(200);
    const html = await res.text();

    // Una tarjeta de estado por wizard del framework (ni el hub de activacion
    // ni la tarjeta "Lanzar campaña" tienen).
    // "class=\"wizard-card-status" (con comilla) no matchea las reglas CSS
    // (.wizard-card-status { ... }), solo los divs de estado.
    const statusCount = html.split('class="wizard-card-status').length - 1;
    expect(statusCount).toBe(allWizards.length);
  });

  it('muestra "Sin configurar" para wizards sin progreso', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/wizards', {
      headers: { Cookie: `session=${session}` },
    }));
    const html = await res.text();
    expect(html).toContain('wizard-card-status none');
    expect(html).toContain('Sin configurar');
  });

  it('muestra ✓ Completo (100%) para el wizard completado', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/wizards', {
      headers: { Cookie: `session=${session}` },
    }));
    const html = await res.text();
    const idxCard = html.indexOf('href="/admin/wizard/general"');
    const idxStatus = html.indexOf('✓ Completo (100%)');
    expect(idxCard).toBeGreaterThan(-1);
    expect(idxStatus).toBeGreaterThan(idxCard);
    expect(html).toContain('wizard-card-status done');
  });

  it('muestra N% · En curso (tope 99) para el wizard parcial', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/wizards', {
      headers: { Cookie: `session=${session}` },
    }));
    const html = await res.text();
    const brand = allWizards.find(w => w.id === 'brand');
    expect(brand).toBeDefined();
    const pct = Math.min(99, Math.round(((0 + 1) / brand!.steps.length) * 100));
    const idxCard = html.indexOf('href="/admin/wizard/brand"');
    const idxStatus = html.indexOf(`${pct}% · En curso`);
    expect(idxCard).toBeGreaterThan(-1);
    expect(idxStatus).toBeGreaterThan(idxCard);
    expect(html).toContain('wizard-card-status progress');
  });
});
