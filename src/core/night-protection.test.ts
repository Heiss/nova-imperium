import { describe, expect, it } from 'vitest';
import {
  hourIn,
  nightAttackRefusal as refusalIn,
  roundSettings,
} from './night-protection.ts';
import { roundRefused, storedValues } from './round.ts';
import { DEFAULT_UNIVERSE, universeErrors } from './universe.ts';

const BERLIN = 'Europe/Berlin';
const nightAttackRefusal = (
  round: Parameters<typeof refusalIn>[0],
  mission: string,
  arrival: number,
  zone = BERLIN,
) => refusalIn(round, mission, arrival, zone);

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

describe('the time zone of the server (#519)', () => {
  it('holds the hours 0 to 7 in UTC without a zone, in Berlin with Europe/Berlin', () => {
    const half = (month: number) => Date.UTC(2026, month, 11, 22, 30);
    // 00:30 in Berlin is 23:30 UTC in winter and 22:30 UTC in summer.
    expect(nightAttackRefusal(on, 'attack', half(6), 'UTC')).toBeNull();
    expect(
      nightAttackRefusal(on, 'attack', half(6) + 2 * 3_600_000, 'UTC'),
    ).toContain('(UTC)');
    expect(nightAttackRefusal(on, 'attack', half(6), BERLIN)).toContain(
      '(Europe/Berlin)',
    );
    expect(
      nightAttackRefusal(on, 'attack', Date.UTC(2026, 0, 11, 23, 30), BERLIN),
    ).toContain('Nachtruhe');
  });

  it('refuses an arrival at 00:30 local time in winter and in summer', () => {
    for (const zone of [BERLIN, 'America/New_York', 'Asia/Kolkata']) {
      for (const [month, dayOfMonth] of [
        [0, 15],
        [6, 15],
      ] as const) {
        // The instant whose wall clock reads 00:30 in the zone on that day.
        let instant = Date.UTC(2026, month, dayOfMonth, 0, 30) - 14 * 3_600_000;
        while (hourIn(zone, new Date(instant)) !== 0) instant += 3_600_000;
        instant += 30 * 60_000 - (instant % 3_600_000 || 0);
        expect(hourIn(zone, new Date(instant))).toBe(0);
        expect(nightAttackRefusal(on, 'attack', instant, zone)).toContain(
          'Nachtruhe',
        );
      }
    }
  });

  it('keeps the wall clock exact at both changes of daylight saving time', () => {
    // Berlin, 2026: forward on 29 March at 01:00 UTC, back on 25 October at 01:00 UTC.
    const hour = (time: number) => hourIn(BERLIN, new Date(time));
    expect(hour(Date.UTC(2026, 2, 29, 0, 59))).toBe(1);
    expect(hour(Date.UTC(2026, 2, 29, 1, 0))).toBe(3);
    expect(hour(Date.UTC(2026, 9, 25, 0, 59))).toBe(2);
    expect(hour(Date.UTC(2026, 9, 25, 1, 0))).toBe(2);
    expect(hour(Date.UTC(2026, 9, 25, 2, 0))).toBe(3);
    expect(hourIn('UTC', new Date(Date.UTC(2026, 2, 29, 1, 0)))).toBe(1);
  });
});
