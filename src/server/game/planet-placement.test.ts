// The fallback of the placement of a new home planet (#671): when the random
// tries find nothing, the first free position of the universe is taken. A
// position is free when no planet stands on it and no lock of a given-up
// colony holds there. The locks are read once per placement, not once per
// position.
import { describe, expect, it, vi } from 'vitest';
import { HOUR_MS, positionLocked } from '../../core/abandon.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import { placePlanet } from './planets.ts';

const START = Date.UTC(2026, 11, 1, 12, 0, 0);

/** A universe of `galaxies`, `systems` and `positions`, with Filler and Newcomer. */
function universeOf(
  galaxies: number,
  systems: number,
  positions: number,
  seed = 42,
): TestCtx {
  const context = testCtx(START, seed);
  context.admin.putSettings([
    ['galaxies', galaxies],
    ['systems', systems],
    ['positions', positions],
  ]);
  addUser(context, 'Filler');
  addUser(context, 'Newcomer');
  return context;
}

/** Every position of the random range (4 to 12) of the galaxy `galaxy` taken: the random tries fail. */
function fillRandomRange(
  context: TestCtx,
  galaxy: number,
  systems: number,
): void {
  context.db.transaction(() => {
    for (let system = 1; system <= systems; system++)
      for (let position = 4; position <= 12; position++)
        addPlanet(context, 'u_Filler', { g: galaxy, s: system, p: position });
  })();
}

/** Every position of the universe in the order of galaxy, system, position. */
const positionsOf = (
  galaxies: number,
  systems: number,
  positions: number,
): { g: number; s: number; p: number }[] =>
  [...Array(galaxies * systems * positions).keys()].map((index) => ({
    g: 1 + Math.floor(index / (systems * positions)),
    s: 1 + (Math.floor(index / positions) % systems),
    p: 1 + (index % positions),
  }));

/** The choice as it was before #671: one lock query per position that no planet stands on. */
function before(
  context: TestCtx,
  galaxies: number,
  systems: number,
  positions: number,
): string | null {
  const used = new Set(context.planets.all().map((planet) => planet.id));
  const spot = positionsOf(galaxies, systems, positions).find(
    (place) =>
      !used.has(`p${place.g}_${place.s}_${place.p}`) &&
      !positionLocked(context.planets.positionLock(place), START),
  );
  return spot ? `p${spot.g}_${spot.s}_${spot.p}` : null;
}

describe('the first free position, when the random tries find nothing (#671)', () => {
  it('is the same position as before: planets, active locks, ended locks and a lock that ends now', () => {
    const galaxies = 2;
    const systems = 12;
    const positions = 12;
    const context = universeOf(galaxies, systems, positions);
    fillRandomRange(context, 2, systems);
    // Galaxy 1: system 1 locked, system 2 locked up to position 2, then a
    // lock that ended, one that ends exactly now (free from now on) ...
    for (let position = 1; position <= positions; position++)
      context.planets.lockPosition(
        { g: 1, s: 1, p: position },
        START + HOUR_MS,
      );
    context.planets.lockPosition({ g: 1, s: 2, p: 1 }, START + HOUR_MS);
    context.planets.lockPosition({ g: 1, s: 2, p: 2 }, START + 1);
    context.planets.lockPosition({ g: 1, s: 2, p: 3 }, START);
    context.planets.lockPosition({ g: 1, s: 2, p: 4 }, START - 1);
    const expected = before(context, galaxies, systems, positions);
    expect(expected).toBe('p1_2_3');
    expect(placePlanet(context, 'u_Newcomer', 'Home', 2).id).toBe(expected);
  });

  it('skips a position a planet stands on, in the order of galaxy, system, position', () => {
    const context = universeOf(2, 12, 12);
    fillRandomRange(context, 2, 12);
    addPlanet(context, 'u_Filler', { g: 1, s: 1, p: 1 });
    addPlanet(context, 'u_Filler', { g: 1, s: 1, p: 3 });
    context.planets.lockPosition({ g: 1, s: 1, p: 2 }, START + HOUR_MS);
    expect(before(context, 2, 12, 12)).toBe('p1_1_4');
    expect(placePlanet(context, 'u_Newcomer', 'Home', 2).id).toBe('p1_1_4');
  });

  it('says the universe is full when every position is taken or locked', () => {
    const context = universeOf(1, 1, 12);
    for (let position = 1; position <= 12; position++)
      if (position % 2)
        addPlanet(context, 'u_Filler', { g: 1, s: 1, p: position });
      else
        context.planets.lockPosition(
          { g: 1, s: 1, p: position },
          START + HOUR_MS,
        );
    expect(() => placePlanet(context, 'u_Newcomer', 'Home', 1)).toThrow(
      'Das Universum ist voll.',
    );
  });

  // The random path (#671): the same seed gives the same position as the choice
  // before, with taken positions and locks (active and ended) in the range the
  // tries draw from, so some tries are refused and others are not.
  it('gives the same position as before with the same seed, locks in the random range included', () => {
    const galaxies = 2;
    const systems = 6;
    const positions = 12;
    /** One world per seed: planets and locks spread over the random range of galaxy 2. */
    const world = (seed: number): TestCtx => {
      const context = universeOf(galaxies, systems, positions, seed);
      for (let system = 1; system <= systems; system++)
        for (let position = 4; position <= 12; position++) {
          const code = (system * 31 + position * 17) % 7;
          const spot = { g: 2, s: system, p: position };
          if (code === 0) addPlanet(context, 'u_Filler', spot);
          else if (code === 1)
            context.planets.lockPosition(spot, START + HOUR_MS);
          else if (code === 2) context.planets.lockPosition(spot, START - 1);
          else if (code === 3) context.planets.lockPosition(spot, START);
        }
      return context;
    };
    /** The choice as it was before #671: a lock query for each try and each position. */
    const chosenBefore = (context: TestCtx, wished: number): string | null => {
      const used = new Set(context.planets.all().map((planet) => planet.id));
      const free = (spot: { g: number; s: number; p: number }): boolean =>
        !used.has(`p${spot.g}_${spot.s}_${spot.p}`) &&
        !positionLocked(context.planets.positionLock(spot), START);
      for (let attempt = 0; attempt < 300; attempt++) {
        const spot = {
          g: wished,
          s: 1 + Math.floor(context.rng() * systems),
          p: 4 + Math.floor(context.rng() * 9),
        };
        if (free(spot)) return `p${spot.g}_${spot.s}_${spot.p}`;
      }
      const first = positionsOf(galaxies, systems, positions).find(free);
      return first ? `p${first.g}_${first.s}_${first.p}` : null;
    };
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const expected = chosenBefore(world(seed), 2);
      const placed = placePlanet(world(seed), 'u_Newcomer', 'Home', 2);
      expect([seed, placed.id]).toEqual([seed, expected]);
      seen.add(placed.id);
    }
    // The seeds reach several different positions, not one.
    expect(seen.size).toBeGreaterThan(5);
  });

  it('asks the table of the locks once for a placement, however many positions are locked', () => {
    // 9 galaxies of 499 systems of 20 positions; the first 3,000 positions
    // are locked, so the fallback walks past all of them.
    const context = universeOf(9, 499, 20);
    fillRandomRange(context, 2, 499);
    context.db.transaction(() => {
      for (let system = 1; system <= 150; system++)
        for (let position = 1; position <= 20; position++)
          context.planets.lockPosition(
            { g: 1, s: system, p: position },
            START + HOUR_MS,
          );
    })();
    const single = vi.spyOn(context.planets, 'positionLock');
    const reads = vi.spyOn(context.planets, 'locks');
    const home = placePlanet(context, 'u_Newcomer', 'Home', 2);
    expect(home.id).toBe('p1_151_1');
    // Before #671: one query for each of the 3,000 locked positions.
    expect(single).not.toHaveBeenCalled();
    expect(reads).toHaveBeenCalledTimes(1);
  }, 60_000);
});
