import { describe, expect, it } from 'vitest';
import {
  nightAttackRefusal,
  nightNote,
  roundSettings,
} from './night-protection.ts';
import { roundRefused, storedValues } from './round.ts';
import { DEFAULT_UNIVERSE, universeErrors } from './universe.ts';

const on = {
  nightProtectionOn: 1,
  nightProtectionStart: 0,
  nightProtectionEnd: 7,
};

describe('night protection', () => {
  it('is opt-in and offers the same live defaults and round defaults', () => {
    expect(storedValues(() => undefined, roundSettings)).toEqual({
      ...on,
      nightProtectionOn: 0,
    });
    expect(DEFAULT_UNIVERSE).toMatchObject({
      roundNightProtectionOn: 0,
      roundNightProtectionStart: 0,
      roundNightProtectionEnd: 7,
    });
  });

  it('refuses the same start and end when active in both admin entry points', () => {
    const settings = { ...on, nightProtectionStart: 7 };
    expect(roundRefused(on, settings, roundSettings)).toEqual([
      roundSettings[2],
    ]);
    expect(
      roundRefused(on, { ...settings, nightProtectionOn: 0 }, roundSettings),
    ).toEqual([]);
    expect(
      universeErrors(
        {
          ...DEFAULT_UNIVERSE,
          roundNightProtectionOn: 1,
          roundNightProtectionStart: 7,
        },
        { g: 1, s: 1, p: 1 },
      ).map((error) => [error.spec.key, error.code]),
    ).toEqual([['roundNightProtectionEnd', 'conflict']]);
  });

  it.each([
    ['winter', Date.UTC(2026, 0, 11, 23), Date.UTC(2026, 0, 12, 6)],
    ['summer', Date.UTC(2026, 6, 11, 22), Date.UTC(2026, 6, 12, 5)],
  ])(
    'uses Berlin wall time and exact boundaries in %s',
    (_season, start, end) => {
      expect(nightAttackRefusal(on, 'attack', start - 1)).toBeNull();
      expect(nightAttackRefusal(on, 'attack', start)).toContain('Nachtruhe');
      expect(nightAttackRefusal(on, 'attack', end - 1)).toContain('Nachtruhe');
      expect(nightAttackRefusal(on, 'attack', end)).toBeNull();
    },
  );

  it('supports a window over midnight and both repetitions of a clock hour', () => {
    const round = { ...on, nightProtectionStart: 23, nightProtectionEnd: 3 };
    const refused = (at: number) => nightAttackRefusal(round, 'attack', at);
    expect(refused(Date.UTC(2026, 9, 24, 20, 59))).toBeNull();
    expect(refused(Date.UTC(2026, 9, 24, 21))).toContain('Nachtruhe');
    expect(refused(Date.UTC(2026, 9, 25, 0, 30))).toContain('Nachtruhe');
    expect(refused(Date.UTC(2026, 9, 25, 1, 30))).toContain('Nachtruhe');
    expect(refused(Date.UTC(2026, 9, 25, 2))).toBeNull();
  });

  it('guards hostile missions only and ignores the window when switched off', () => {
    const midnight = Date.UTC(2026, 0, 11, 23);
    for (const mission of ['attack', 'moonbreak', 'missile', 'spy']) {
      expect(nightAttackRefusal(on, mission, midnight)).toContain('Nachtruhe');
      expect(
        nightAttackRefusal({ ...on, nightProtectionOn: 0 }, mission, midnight),
      ).toBeNull();
    }
    for (const mission of [
      'transport',
      'deploy',
      'hold',
      'expedition',
      'colonize',
      'harvest',
    ])
      expect(nightAttackRefusal(on, mission, midnight)).toBeNull();
    expect(nightAttackRefusal(on, 'attack', Number.NaN)).toBe(
      'Ungültige Ankunftszeit.',
    );
  });
});

describe('the row „Nachtruhe“ of the fleet form (#579)', () => {
  it('names the hours while the night protection is on, and is not there while off', () => {
    const round = { nightProtectionStart: 23, nightProtectionEnd: 6 };
    expect(nightNote({ ...round, nightProtectionOn: 1 })).toBe(
      'Keine Angriffe mit Ankunft von 23:00 bis 06:00 Uhr (Berlin)',
    );
    expect(nightNote({ ...round, nightProtectionOn: 0 })).toBeNull();
  });
});
