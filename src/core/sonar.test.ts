import { describe, expect, test } from 'vitest';
import { phalanxRange } from './phalanx.ts';
import {
  isSpent,
  probesLost,
  promethiumUsed,
  runHours,
  SONAR_PROBES,
  SONAR_TANK,
  sonarRange,
} from './sonar.ts';

describe('the run time of the Auspex-Sondenschiff (#747)', () => {
  test('runs 25 + 25 · level hours', () => {
    expect([1, 5, 10].map(runHours)).toEqual([50, 150, 275]);
  });

  test('has the range of the Auspex-Phalanx at the same level', () => {
    for (const level of [0, 1, 2, 5, 9])
      expect(sonarRange(level)).toBe(phalanxRange(level));
  });

  test('loses one probe and 2,000 Promethium per hour at level 1', () => {
    expect(probesLost(1, 1)).toBe(1);
    expect(probesLost(1, 6)).toBe(6);
    expect(promethiumUsed(1, 1)).toBe(2000);
    expect(promethiumUsed(1, 25)).toBe(50_000);
  });

  test('loses one probe per three hours at level 5, rounded down', () => {
    expect(probesLost(5, 2)).toBe(0);
    expect(probesLost(5, 3)).toBe(1);
    expect(probesLost(5, 149)).toBe(49);
  });

  test('uses up probes and tank at the same moment, at every level', () => {
    for (const level of [1, 2, 3, 5, 10, 20]) {
      const total = runHours(level);
      expect(probesLost(level, total)).toBe(SONAR_PROBES);
      expect(promethiumUsed(level, total)).toBe(SONAR_TANK);
      expect(probesLost(level, total - 1)).toBeLessThan(SONAR_PROBES);
      expect(promethiumUsed(level, total - 1)).toBeLessThan(SONAR_TANK);
      expect(isSpent(level, total - 1)).toBe(false);
      expect(isSpent(level, total)).toBe(true);
    }
  });

  test('never goes below 0 or above the load, whatever the time', () => {
    expect(probesLost(1, -5)).toBe(0);
    expect(promethiumUsed(1, -5)).toBe(0);
    expect(probesLost(1, 10_000)).toBe(SONAR_PROBES);
    expect(promethiumUsed(1, 10_000)).toBe(SONAR_TANK);
  });
});
