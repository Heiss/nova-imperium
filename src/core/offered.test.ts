// The rule „offered“ of a catalog entry (#375): one rule per entry, asked by
// the lists, the checks, the hints and the Lexicanum.
import { describe, expect, it } from 'vitest';
import { ENTRIES } from '../features/index.gen.ts';
import { BUILD, entryOffered, RES } from './catalog.ts';
import { buildErrors, orderErrors, researchErrors } from './economy-checks.ts';
import { planet, U } from '../test/fixtures.ts';
import type { Universe } from './types.ts';

const MARKET_OFF: Universe = { ...U, roundMarketOn: 0 };
const COLONY_ON: Universe = {
  ...U,
  roundColonyResearch: 1,
  roundColonyBase: 6,
};
const COLONY_NO_BASE: Universe = {
  ...U,
  roundColonyResearch: 1,
  roundColonyBase: 0,
};
const idle = { research: {}, ['rq']: null };

/** The codes of the check of an entry of `kind` on a place that meets every requirement. */
function refusalOf(kind: string, name: string, universe: Universe): string[] {
  const place = planet({ ['b']: { ['lab']: 9, yard: 9, robot: 9 } });
  if (kind === 'building') return buildErrors(place, idle, name, universe);
  if (kind === 'research') return researchErrors(place, idle, name, universe);
  return orderErrors(place, idle, name, 1, universe);
}

describe('entryOffered (#375)', () => {
  it('offers an entry without a rule, and a name that is no entry', () => {
    expect(entryOffered('metal', U)).toBe(true);
    expect(entryOffered('lf', U)).toBe(true);
    expect(entryOffered('no-such-entry', U)).toBe(true);
  });

  it('offers the Handelsposten while the marketplace is on, and by default', () => {
    expect(entryOffered('market', U)).toBe(true);
    expect(entryOffered('market', { ...U, roundMarketOn: 1 })).toBe(true);
    expect(entryOffered('market', MARKET_OFF)).toBe(false);
  });

  it('offers the Kolonialverwaltung only with the research on and a base limit', () => {
    expect(entryOffered('colonial', U)).toBe(false);
    expect(entryOffered('colonial', COLONY_ON)).toBe(true);
    expect(entryOffered('colonial', COLONY_NO_BASE)).toBe(false);
    expect(
      entryOffered('colonial', { ...COLONY_ON, roundColonyResearch: 0 }),
    ).toBe(false);
  });

  it('refuses every entry with a rule in its check while it is not offered, whatever its kind', () => {
    const universes = [U, MARKET_OFF, COLONY_ON, COLONY_NO_BASE];
    const ruled = ENTRIES.filter(([, entry]) => 'offered' in entry);
    expect(ruled.map(([name]) => name).sort()).toEqual(
      expect.arrayContaining(['colonial', 'market']),
    );
    const cases = ruled.flatMap(([name, entry]) =>
      universes
        .filter((universe) => !entryOffered(name, universe))
        .map((universe) => ({ name, kind: entry.kind, universe })),
    );
    expect(cases.length).toBeGreaterThanOrEqual(4);
    for (const { name, kind, universe } of cases)
      expect(
        refusalOf(kind, name, universe),
        `${name} in ${JSON.stringify(universe)}`,
      ).toContain(
        kind === 'building' || kind === 'research' ? 'off' : 'notOffered',
      );
    expect(Object.keys(BUILD)).toContain('market');
    expect(Object.keys(RES)).toContain('colonial');
  });

  it('does not refuse an order of a unit without a rule, with or without the universe', () => {
    const place = planet({ ['b']: { yard: 9, robot: 9 } });
    expect(orderErrors(place, idle, 'lf', 1)).not.toContain('notOffered');
    expect(orderErrors(place, idle, 'lf', 1, U)).not.toContain('notOffered');
  });
});
