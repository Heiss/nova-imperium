// The two catalog entries of the Auspex-Sondenschiff (#747, owner, 2026-12-04)
// as the owner confirmed them: the research Auspex-Sondierung and the ship.
// A change of one value is a change of the game, so the values stand here
// as numbers.
import { describe, expect, it } from 'vitest';
import { RES, SHIPS } from './catalog.ts';
import { lvlCost } from './components/leveled.ts';

describe('the research Auspex-Sondierung', () => {
  it('needs a Forschungslabor 5, Auspex-Lehre 6, Auspex-Kartographie 2 and Impulsantrieb 5', () => {
    expect(JSON.stringify(RES.sonar!.req)).toBe(
      '{"b":{"lab":5},"r":{"spy":6,"carto":2,"impulse":5}}',
    );
  });

  it('costs 4,000 / 8,000 / 4,000 at level 1 and doubles with every level', () => {
    expect(lvlCost(RES.sonar!, 1)).toEqual([4000, 8000, 4000]);
    expect(lvlCost(RES.sonar!, 2)).toEqual([8000, 16000, 8000]);
  });
});

describe('the Auspex-Sondenschiff', () => {
  const ship = SHIPS.sonarship!;

  it('needs a Raumschiffwerft 8 and the research Auspex-Sondierung 1', () => {
    expect(JSON.stringify(ship.req)).toBe('{"b":{"yard":8},"r":{"sonar":1}}');
  });

  it('costs 10,000 / 20,000 / 10,000 and carries nothing', () => {
    expect(ship.cost).toEqual([10000, 20000, 10000]);
    expect(ship.cargo).toBe(0);
  });

  it('is slow, flies on the impulse drive and burns 1 Promethium per distance', () => {
    expect(ship.speed).toBe(250);
    expect(ship.drive).toBe('impulse');
    expect(ship.fuel).toBe(1);
  });

  it('has next to no defense: attack and shield 0.01', () => {
    expect(ship.atk).toBe(0.01);
    expect(ship.sh).toBe(0.01);
  });
});
