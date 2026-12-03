/**
 * best-time-to-post.test.ts - Unit tests for the best-time-to-post recommendation engine.
 *
 * Covers heuristic slot generation, heatmap building, time formatting, network
 * labeling, and fallback explanations.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect } from 'bun:test';
import { getBestTimesToPost, getBestTimeHeatmap, formatBestTimeSlot, getNetworkLabel, explainBestTime } from './best-time-to-post';

/**
 * Best time to post engine - Tests recommendation helpers.
 *
 * Verifies heuristic slots, heatmap data, formatting, network labels,
 * and fallback explanations when no historical data exists.
 */
describe('Best time to post engine', () => {
  it('devuelve slots heurísticos cuando no hay datos históricos', () => {
    const slots = getBestTimesToPost({ network: 'twitter', count: 5 });
    expect(Array.isArray(slots)).toBe(true);
    expect(slots.length).toBeGreaterThan(0);
    for (const slot of slots) {
      expect(typeof slot.dayOfWeek).toBe('string');
      expect(typeof slot.hour).toBe('number');
      expect(typeof slot.score).toBe('number');
      expect(['high', 'medium', 'low']).toContain(slot.confidence);
    }
  });

  it('respeta el parámetro count', () => {
    const slots = getBestTimesToPost({ count: 3 });
    expect(slots.length).toBeLessThanOrEqual(3);
  });

  it('genera un heatmap con celdas', () => {
    const heatmap = getBestTimeHeatmap('linkedin_personal', 30);
    expect(typeof heatmap.maxScore).toBe('number');
    expect(Array.isArray(heatmap.cells)).toBe(true);
    expect(heatmap.cells.length).toBeGreaterThan(0);
    for (const cell of heatmap.cells) {
      expect(cell.dayIndex).toBeGreaterThanOrEqual(0);
      expect(cell.dayIndex).toBeLessThanOrEqual(6);
      expect(cell.hour).toBeGreaterThanOrEqual(0);
      expect(cell.hour).toBeLessThanOrEqual(23);
    }
  });

  it('formatea un slot', () => {
    const slot = { dayOfWeek: 'Martes', hour: 18, score: 42, confidence: 'high' as const };
    expect(formatBestTimeSlot(slot)).toBe('Martes a las 18:00');
  });

  it('devuelve etiqueta de red conocida', () => {
    expect(getNetworkLabel('linkedin_personal')).toBe('LinkedIn personal');
    expect(getNetworkLabel()).toBe('Todas las redes');
  });

  it('explainBestTime retorna una explicación fallback sin LLM', async () => {
    const slot = { dayOfWeek: 'Lunes', hour: 9, score: 10, confidence: 'low' as const };
    const explanation = await explainBestTime('twitter', slot);
    expect(typeof explanation).toBe('string');
    expect(explanation.length).toBeGreaterThan(0);
  });
});
