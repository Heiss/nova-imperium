// Lost attacker cargo into the Trümmerfeld (#520): the round setting and the
// cargo part.
import { describe, expect, it } from 'vitest';
import { cargoDebrisOn, lostCargo, roundSettings } from './cargo-debris.ts';
import { roundRefused, storedValues } from './round.ts';
import { DEFAULT_UNIVERSE } from './universe.ts';

describe('the round setting „Verlorene Ladung ins Trümmerfeld“ (#520)', () => {
  it('is off by default, as in „Klassisch“, and live in the universe settings', () => {
    expect(storedValues(() => undefined, roundSettings)).toEqual({
      cargoDebris: 0,
    });
    expect(DEFAULT_UNIVERSE).toMatchObject({ roundCargoDebris: 0 });
    expect(roundSettings[0]).toMatchObject({
      label: 'Verlorene Ladung ins Trümmerfeld',
      live: true,
      min: 0,
      max: 1,
    });
  });

  it('is on only at 1; a round without the value is off', () => {
    expect(cargoDebrisOn({ cargoDebris: 1 })).toBe(true);
    expect(cargoDebrisOn({ cargoDebris: 0 })).toBe(false);
    expect(cargoDebrisOn({})).toBe(false);
  });

  it('takes An and Aus, nothing else', () => {
    const now = { cargoDebris: 0 };
    expect(roundRefused(now, { cargoDebris: 1 }, roundSettings)).toEqual([]);
    expect(roundRefused(now, { cargoDebris: 2 }, roundSettings)).toEqual([
      roundSettings[0],
    ]);
  });
});

describe('the cargo part', () => {
  it('is the Adamant and Psikristall the holds no longer keep; Promethium has none', () => {
    expect(
      lostCargo({ m: 3000, c: 2000, d: 1000 }, { m: 1000, c: 500, d: 0 }),
    ).toEqual({ m: 2000, c: 1500 });
    expect(lostCargo({ m: 10, c: 20, d: 30 }, { m: 10, c: 20, d: 30 })).toEqual(
      { m: 0, c: 0 },
    );
  });
});
