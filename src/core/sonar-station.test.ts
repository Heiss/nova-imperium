// The Sondenschiff that stands at its position (#747, okf/features/auspex-probe-ship.md):
// what it has left at a time, what it takes home, and the flights of its range.
import fastCheck from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HOUR_MS } from './holding.ts';
import { phalanxRange, scanFlights } from './phalanx.ts';
import {
  SONAR_PROBES,
  SONAR_TANK,
  runHours,
  sonarOpen,
  sonarRange,
} from './sonar.ts';
import {
  afterStation,
  inSonarRange,
  isStation,
  levelOfRun,
  sonarFlights,
  stationAt,
  stationHours,
  stationOf,
} from './sonar-station.ts';
import type { Fleet } from './types.ts';

const ship = (over: Partial<Fleet> = {}): Fleet => ({
  id: 's',
  owner: 'a',
  from: 'p1_1_1',
  fromC: { g: 1, s: 1, p: 1 },
  to: 'p1_10_5',
  toC: { g: 1, s: 10, p: 5 },
  mission: 'sonar',
  ships: { sonarship: 1, probe: SONAR_PROBES },
  cargo: { m: 0, c: 0, d: SONAR_TANK },
  dep: 0,
  arr: 1000,
  ret: 9_000_000_000,
  state: 'hold',
  recalled: false,
  fuel: 0,
  hold: runHours(1) * HOUR_MS,
  ...over,
});

describe('the range of the ship', () => {
  it('is that of the Auspex-Phalanx at every level', () => {
    for (let level = 0; level <= 12; level++)
      expect(sonarRange(level)).toBe(phalanxRange(level));
  });

  it('counts the systems in the same galaxy, both ends included, and nothing beyond or in another galaxy', () => {
    const origin = { g: 1, s: 10, p: 5 };
    expect(inSonarRange(origin, { g: 1, s: 7, p: 1 }, 2)).toBe(true);
    expect(inSonarRange(origin, { g: 1, s: 13, p: 15 }, 2)).toBe(true);
    expect(inSonarRange(origin, { g: 1, s: 6, p: 1 }, 2)).toBe(false);
    expect(inSonarRange(origin, { g: 1, s: 14, p: 1 }, 2)).toBe(false);
    expect(inSonarRange(origin, { g: 2, s: 10, p: 5 }, 2)).toBe(false);
    expect(inSonarRange(origin, origin, 0)).toBe(false);
    expect(inSonarRange(origin, origin, 1)).toBe(true);
  });
});

describe('the run of the ship', () => {
  it('counts whole hours from the arrival, never negative', () => {
    expect(stationHours(1000, 1000)).toBe(0);
    expect(stationHours(1000, 1000 + HOUR_MS - 1)).toBe(0);
    expect(stationHours(1000, 1000 + HOUR_MS)).toBe(1);
    expect(stationHours(1000, 500)).toBe(0);
  });

  it('finds the level back from the run time', () => {
    for (let level = 1; level <= 20; level++)
      expect(levelOfRun(runHours(level) * HOUR_MS)).toBe(level);
  });

  it('uses probes and Promethium up together: the full load at 0 hours, nothing at the run time', () => {
    for (const level of [1, 3, 10]) {
      expect(stationAt(level, 0)).toEqual({
        probes: SONAR_PROBES,
        tank: SONAR_TANK,
        spent: false,
      });
      expect(stationAt(level, runHours(level))).toEqual({
        probes: 0,
        tank: 0,
        spent: true,
      });
      expect(stationAt(level, runHours(level) - 1).spent).toBe(false);
    }
    // Level 1: one probe and 2,000 Promethium per hour.
    expect(stationAt(1, 6)).toMatchObject({ probes: 44, tank: 88_000 });
  });

  it('never gives more than was loaded or less than nothing, and uses up monotonically', () => {
    fastCheck.assert(
      fastCheck.property(
        fastCheck.nat(19).map((offset) => offset + 1),
        fastCheck.nat(600),
        fastCheck.nat(600),
        (level, first, second) => {
          const [earlier, later] =
            first < second ? [first, second] : [second, first];
          const early = stationAt(level, earlier);
          const late = stationAt(level, later);
          expect(late.probes).toBeLessThanOrEqual(early.probes);
          expect(late.tank).toBeLessThanOrEqual(early.tank);
          expect(late.probes).toBeGreaterThanOrEqual(0);
          expect(late.tank).toBeLessThanOrEqual(SONAR_TANK);
          expect(late.spent).toBe(later >= runHours(level));
        },
      ),
    );
  });

  it('reads the level and the hours from the fleet', () => {
    const fleet = ship();
    expect(stationOf(fleet, fleet.arr + 10 * HOUR_MS)).toEqual(
      stationAt(1, 10),
    );
    expect(stationOf({ arr: 0, hold: undefined }, 99 * HOUR_MS).spent).toBe(
      true,
    );
  });
});

describe('what the ship takes home', () => {
  it('leaves what it did not use: the probes as a count, the Promethium as a number, nothing else changed', () => {
    const fleet = ship({ ships: { sonarship: 1, probe: 50, colony: 2 } });
    const home = afterStation(fleet, fleet.arr + 10 * HOUR_MS);
    expect(home).toEqual({
      ships: { sonarship: 1, probe: 40, colony: 2 },
      cargo: { m: 0, c: 0, d: 80_000 },
    });
    // The fleet itself is not changed.
    expect(fleet.ships.probe).toBe(50);
  });

  it('writes no key for probes that are all used, and keeps the other cargo', () => {
    const fleet = ship({ cargo: { m: 5, c: 6, d: SONAR_TANK } });
    const home = afterStation(fleet, fleet.arr + runHours(1) * HOUR_MS);
    expect(home.ships).toEqual({ sonarship: 1 });
    expect(home.cargo).toEqual({ m: 5, c: 6, d: 0 });
  });
});

describe('the flights in the range', () => {
  const flight = (over: Partial<Fleet>): Fleet =>
    ship({
      id: over.id ?? 'x',
      owner: 'b',
      mission: 'attack',
      state: 'out',
      ships: { colony: 1 },
      from: 'p1_30_1',
      fromC: { g: 1, s: 30, p: 1 },
      to: 'p1_31_1',
      toC: { g: 1, s: 31, p: 1 },
      arr: 5000,
      ret: 9000,
      ...over,
    });

  const origin = { g: 1, s: 10, p: 5 };

  it('lists the fleets of others that start or end in the range, by arrival', () => {
    const fleets = [
      flight({
        id: 'late',
        to: 'p1_9_1',
        toC: { g: 1, s: 9, p: 1 },
        arr: 7000,
      }),
      flight({
        id: 'early',
        from: 'p1_12_1',
        fromC: { g: 1, s: 12, p: 1 },
        arr: 6000,
      }),
      flight({ id: 'out' }),
    ];
    expect(
      sonarFlights(fleets, origin, 'a', 2).map((fleet) => fleet.arr),
    ).toEqual([6000, 7000]);
  });

  it('leaves out the own fleets and a ship that stands, and shows a ship that flies', () => {
    const fleets = [
      flight({ id: 'mine', owner: 'a', toC: origin }),
      flight({
        id: 'other ship stands',
        owner: 'b',
        mission: 'sonar',
        state: 'hold',
        toC: origin,
        hold: HOUR_MS,
      }),
      flight({
        id: 'other ship flies',
        owner: 'b',
        mission: 'sonar',
        state: 'out',
        toC: origin,
        hold: HOUR_MS,
        arr: 8000,
      }),
    ];
    expect(sonarFlights(fleets, origin, 'a', 2)).toHaveLength(1);
    expect(sonarFlights(fleets, origin, 'a', 2)[0]!.arr).toBe(8000);
  });

  it('shows the same flight as the scan of the Phalanx for a planet in the range', () => {
    const fleet = flight({
      id: 'fleet',
      from: 'p1_30_1',
      fromC: { g: 1, s: 30, p: 1 },
      to: 'p1_11_4',
      toC: { g: 1, s: 11, p: 4 },
    });
    expect(sonarFlights([fleet], origin, 'a', 2)).toEqual(
      scanFlights([fleet], 'p1_11_4'),
    );
  });

  it('shows nothing without a level', () => {
    expect(
      sonarFlights([flight({ toC: { g: 1, s: 10, p: 1 } })], origin, 'a', 0),
    ).toEqual([]);
  });
});

describe('the switch of the round', () => {
  it('is off unless the admin turned it on, the default (owner, 2026-12-04)', () => {
    expect(sonarOpen({})).toBe(false);
    expect(sonarOpen({ sonarOn: undefined })).toBe(false);
    expect(sonarOpen({ sonarOn: 0 })).toBe(false);
    expect(sonarOpen({ sonarOn: 1 })).toBe(true);
  });
});

describe('isStation', () => {
  it('is true for the mission with a run time and false for any other, known or not', () => {
    expect(isStation({ mission: 'sonar' })).toBe(true);
    expect(isStation({ mission: 'attack' })).toBe(false);
    expect(isStation({ mission: 'nope' as Fleet['mission'] })).toBe(false);
  });
});
