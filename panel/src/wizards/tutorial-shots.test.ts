/**
 * tutorial-shots.test.ts - CW-128 integrity test (CW-130: PARITY freshness
 * marker shape {src_hash, shot, shot_sha256, updated_ts, route}).
 *
 * The embedded tutorial panels show REAL screenshots of the wizard windows
 * (public/docs-shots/*.png), captured by scripts/capture-tutorial-shots.ts
 * with REAL navigation: it spawns the panel on a temporary seeded DB, logs
 * in with a real admin session and navigates each window's real route with
 * Playwright (owner mandate: real system images, real navigation control).
 *
 * What this test verifies (fast, no server):
 *  - registry integrity (wizard/step/tutorialId resolution);
 *  - manifest structure: every registered window is present, no legacy
 *    fields, captured entries carry a shot path whose sha256 matches the
 *    PNG on disk, and the real route they were captured from.
 *
 * What this test deliberately does NOT do: re-render or re-capture windows
 * to detect "UI changed". With real-navigation capture that would mean
 * spawning the panel server + Chromium inside the bun test runner for every
 * window (minutes of wall time, port/DB flakiness in CI). The strict drift
 * gate lives in the capture script instead:
 *
 *   bun run tutorial-shots:capture --check
 *
 * which re-navigates every captured window, diffs pixels via
 * src/visual/png-diff.ts (threshold 0.15%, same as visual-regression) and
 * compares the normalized HTML src_hash, exiting 1 on drift. Run it after
 * any UI change touching the wizard framework or a wizard step.
 *
 * Windows registered but not captured yet stay 'pending' (exempt, with a
 * visible warning) until the capture script reaches them.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect } from 'bun:test';
import { existsSync } from 'fs';
import { resolve } from 'path';

import { wizardById } from './index';
import { onboardingWizard } from './onboarding';
import { adsOnboardingWizard } from './ads-onboarding';
import { byokWizard } from './byok';
import type { Wizard } from '../wizard-framework';
import { CREDENTIAL_TUTORIALS } from './credential-tutorials';
import { SERVICE_TUTORIALS } from './service-tutorials';
import {
  CAPTURE_NOW,
  PANEL_ROOT,
  TUTORIAL_SHOT_WINDOWS,
  loadTutorialShotsManifest,
  tutorialShotFileSha256,
} from './tutorial-shots';

/**
 * Wizards served by dedicated routes are not part of the generic registry.
 * Keep in sync with resolveWizard() in scripts/capture-tutorial-shots.ts.
 */
function resolveWizard(wizardId: string): Wizard | undefined {
  if (wizardId === 'onboarding') return onboardingWizard;
  if (wizardId === 'ads-onboarding') return adsOnboardingWizard;
  if (wizardId === 'byok') return byokWizard;
  return wizardById[wizardId];
}

describe('tutorial shots registry (CW-128)', () => {
  it('every registered tutorialId exists in SERVICE_TUTORIALS or CREDENTIAL_TUTORIALS', () => {
    for (const win of TUTORIAL_SHOT_WINDOWS) {
      const known = Boolean(SERVICE_TUTORIALS[win.tutorialId]) || Boolean(CREDENTIAL_TUTORIALS[win.tutorialId]);
      expect(known, `unknown tutorialId ${win.tutorialId} for window ${win.key}`).toBe(true);
    }
  });

  it('every registered wizardId resolves to a wizard', () => {
    for (const win of TUTORIAL_SHOT_WINDOWS) {
      expect(resolveWizard(win.wizardId), `wizard ${win.wizardId} not found for window ${win.key}`).toBeTruthy();
    }
  });

  it('every registered stepId exists in its wizard', () => {
    for (const win of TUTORIAL_SHOT_WINDOWS) {
      const wizard = resolveWizard(win.wizardId)!;
      expect(
        wizard.steps.some((s) => s.id === win.stepId),
        `step ${win.stepId} not found in wizard ${win.wizardId}`,
      ).toBe(true);
    }
  });

  it('every CAPTURE_NOW window is registered', () => {
    const keys = new Set(TUTORIAL_SHOT_WINDOWS.map((w) => w.key));
    for (const key of CAPTURE_NOW) {
      expect(keys.has(key), `${key} is in CAPTURE_NOW but not in TUTORIAL_SHOT_WINDOWS`).toBe(true);
    }
  });
});

describe('tutorial shots manifest integrity (CW-128, CW-130 PARITY shape)', () => {
  const manifest = loadTutorialShotsManifest();

  it('manifest exists and covers every registered window', () => {
    expect(manifest, 'public/docs-shots/manifest.json missing — run: bun run tutorial-shots:capture').toBeTruthy();
    const keys = new Set(manifest!.entries.map((e) => e.key));
    for (const win of TUTORIAL_SHOT_WINDOWS) {
      expect(keys.has(win.key), `window ${win.key} missing from the manifest`).toBe(true);
    }
  });

  it('every entry uses the PARITY freshness shape (no legacy fields)', () => {
    expect(manifest).toBeTruthy();
    for (const entry of manifest!.entries) {
      const legacy = entry as unknown as Record<string, unknown>;
      expect('htmlHash' in legacy, `${entry.key} still has legacy htmlHash — migrate the manifest`).toBe(false);
      expect('pngMd5' in legacy, `${entry.key} still has legacy pngMd5 — migrate the manifest`).toBe(false);
      expect('png' in legacy, `${entry.key} still has legacy png — migrate the manifest`).toBe(false);
      expect('capturedAt' in legacy, `${entry.key} still has legacy capturedAt — migrate the manifest`).toBe(false);
      expect(typeof entry.src_hash).toBe('string');
      expect(typeof entry.shot).toBe('string');
      expect(typeof entry.shot_sha256).toBe('string');
      expect(typeof entry.updated_ts).toBe('string');
      expect(typeof entry.route).toBe('string');
      if (entry.status === 'captured') {
        expect(entry.src_hash.length, `${entry.key} src_hash empty`).toBeGreaterThan(0);
        expect(entry.shot, `${entry.key} captured without shot path`).toBeTruthy();
        expect(entry.shot_sha256.length, `${entry.key} shot_sha256 empty`).toBeGreaterThan(0);
        expect(entry.updated_ts, `${entry.key} captured without updated_ts`).toBeTruthy();
        expect(entry.route, `${entry.key} captured without the real route`).toBeTruthy();
      } else {
        expect(entry.shot, `${entry.key} pending entry must not carry a shot path`).toBe('');
        expect(entry.shot_sha256, `${entry.key} pending entry must not carry shot_sha256`).toBe('');
        expect(entry.updated_ts, `${entry.key} pending entry must not carry updated_ts`).toBe('');
      }
    }
  });

  for (const win of TUTORIAL_SHOT_WINDOWS) {
    it(`window ${win.key} PNG on disk matches the manifest`, () => {
      expect(manifest).toBeTruthy();
      const entry = manifest!.entries.find((e) => e.key === win.key)!;
      if (entry.status === 'pending') {
        console.warn(
          `⚠️  pending window ${win.key}${entry.note ? ` (${entry.note})` : ''} — capture it with: bun run tutorial-shots:capture`,
        );
        return; // pending windows are exempt until captured
      }
      const pngPath = resolve(PANEL_ROOT, entry.shot);
      // Credential-page screenshots are local-only by policy (gitignored: they may show secrets), so a clean clone has none.
      if (/-credentials\.png$/.test(entry.shot) && !existsSync(pngPath)) return;
      expect(existsSync(pngPath), `screenshot ${entry.shot} missing — re-run: bun run tutorial-shots:capture --update`).toBe(true);
      expect(tutorialShotFileSha256(pngPath), `screenshot ${entry.shot} corrupted, re-run: bun run tutorial-shots:capture --update`).toBe(entry.shot_sha256);
    });
  }
});
