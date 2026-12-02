// Determinism of the core rules (#556): units in the order of the game (4),
// affordability with whole stocks (5), powers the same on every engine (6).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../test/fixtures.ts';
import { buildSide, battle } from './battle.ts';
import { inGameOrder } from './catalog.ts';
import { lvlCost } from './components/leveled.ts';
import { capOf } from './components/storage.ts';
import { afford, maxAfford } from './economy.ts';
import { raidFleet } from './expedition.ts';
import { power } from './power.ts';
import { POWERS, TABLE_TOP } from './power-table.ts';
import { growth } from './rates.ts';

describe('the units in the order of the game (#556, 4)', () => {
  it('builds a side and fights the same, whatever order its object has', () => {
    const one = { units: { lf: 3, bs: 1, sc: 2 }, tech: { weapons: 2 } };
    const other = { units: { sc: 2, bs: 1, lf: 3 }, tech: { weapons: 2 } };
    expect(buildSide(other)).toEqual(buildSide(one));
    expect(buildSide(one).map((u) => u.key)).toEqual([
      ...inGameOrder(one.units).flatMap(([k, n]) => Array(n).fill(k)),
    ]);
    const def = { units: { lf: 4 }, tech: {} };
    expect(battle(other, def, seeded(7))).toEqual(battle(one, def, seeded(7)));
  });

  it('draws the raiders the same, whatever order the fleet was read in', () => {
    const a = raidFleet(seeded(3), 'pirates', 'large', {
      lf: 1000,
      bs: 400,
      sc: 700,
    });
    const b = raidFleet(seeded(3), 'pirates', 'large', {
      sc: 700,
      bs: 400,
      lf: 1000,
    });
    expect(b).toEqual(a);
  });

  it('puts the entries in the order of the game, unknown keys last by name', () => {
    expect(inGameOrder({ zz: 1, bs: 2, aa: 3, lf: 4 }).map(([k]) => k)).toEqual(
      ['lf', 'bs', 'aa', 'zz'],
    );
  });
});

describe('affordability with whole stocks (#556, 5)', () => {
  it('does not pay 100 with a stock of 99.9, as the bar shows 99', () => {
    const res = (m: number, c = 0, d = 0) => ({ res: { m, c, d } });
    expect(afford(res(99.9), [100, 0, 0])).toBe(false);
    expect(afford(res(100), [100, 0, 0])).toBe(true);
    expect(afford(res(500, 49.9), [100, 50, 0])).toBe(false);
    expect(afford(res(500, 500, 9.99), [100, 50, 10])).toBe(false);
    expect(afford(res(300.9, 300, 300), [100, 100, 100], 3)).toBe(true);
    expect(maxAfford(res(100.5), [50.25, 0, 0])).toBe(1);
  });
});

describe('powers the same on every engine (#556, 6)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('holds the frozen table equal to Math.pow of the server', () => {
    for (const [base, row] of POWERS) {
      expect(row).toHaveLength(TABLE_TOP + 1);
      row.forEach((v, e) => expect(v, `${base}^${e}`).toBe(Math.pow(base, e)));
    }
    expect(power(2, -1)).toBe(Math.pow(2, -1));
    expect(power(1.5, -1)).toBe(Math.pow(1.5, -1));
    expect(power(3, 4)).toBe(81);
    expect(power(1.1, 0)).toBe(1);
    expect(power(2, TABLE_TOP + 2)).toBe(2 ** (TABLE_TOP + 2));
    expect(() => power(2, 0.5)).toThrow('The exponent 0.5 is not whole.');
  });

  it('gives the same costs, stores and production on an engine whose Math.pow differs in the last bit', () => {
    const levels = Array.from({ length: 40 }, (_, l) => l);
    const now = () =>
      levels.map((l) => [
        growth(l),
        capOf(l, { baseStore: 10000 }),
        lvlCost({ cost: [60, 15, 0], f: 1.5 }, l + 1),
        lvlCost({ cost: [48, 24, 0], f: 1.6 }, l + 1),
        lvlCost({ cost: [900, 360, 180], f: 1.8 }, l + 1),
        lvlCost({ cost: [0, 800, 400] }, l + 1),
      ]);
    const node = now();
    const pow = Math.pow;
    vi.spyOn(Math, 'pow').mockImplementation(
      (b, e) => pow(b, e) * (1 + 2 ** -52),
    );
    expect(now()).toEqual(node);
  });
});
