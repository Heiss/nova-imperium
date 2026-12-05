// The rule „offered“ at the command boundary (#375; owner, 2026-11-29 and
// 2026-11-30): the server checks it with the current rules of the round, so a
// hidden or disabled control of a page that was loaded before the admin
// switched the feature off cannot get an order through. Each case loads the
// state while the round offers the entry or mission, changes the round, and
// sends the order through `runAction`: it is refused, and the resources, the
// queues, the ships and the fleets stay as they were.
import { describe, expect, it } from 'vitest';
import { HOLD_OFF_REFUSAL } from '../../core/hold-texts.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import { runAction } from './dispatch.ts';
import { stateFor } from './state.ts';

const rich = { m: 1e7, c: 1e7, d: 1e7 };
const dispatch = (
  context: TestCtx,
  player: string,
  data: Record<string, unknown>,
) => runAction(context, player, data as never);
const settings = (context: TestCtx, values: Record<string, number>): void =>
  context.admin.putSettings(Object.entries(values));

/** Loads the page of `account`, as the browser did before the round changed. */
const load = (context: TestCtx, account: string): Record<string, unknown> =>
  stateFor(context, context.players.get(account)!);

describe('a building the round no longer offers (#375)', () => {
  it('refuses the Handelsposten after the marketplace was switched off, and changes nothing', () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna');
    addPlanet(context, anna.id, {
      ['b']: { robot: 4, market: 2 },
      ['res']: rich,
    });
    settings(context, { roundMarketOn: 1 });
    expect(load(context, anna.id)).toBeTruthy();
    settings(context, { roundMarketOn: 0 });
    const before = context.planets.home(anna.id)!;
    expect(() =>
      dispatch(context, anna.id, {
        type: 'build',
        ['key']: 'market',
        planet: before.id,
      }),
    ).toThrow('Der Marktplatz ist in dieser Runde geschlossen.');
    expect(context.planets.home(anna.id)).toEqual(before);
    expect(before.bq).toBeNull();
  });
});

describe('a research the round no longer offers (#375)', () => {
  it('refuses the Kolonialverwaltung after the research was switched off, and changes nothing', () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna', {
      research: { ['spy']: 4, impulse: 3 },
    });
    addPlanet(context, anna.id, { ['b']: { ['lab']: 3 }, ['res']: rich });
    settings(context, { roundColonyBase: 6, roundColonyResearch: 1 });
    expect(load(context, anna.id)).toBeTruthy();
    settings(context, { roundColonyResearch: 0 });
    const planet = context.planets.home(anna.id)!;
    const player = context.players.get(anna.id)!;
    expect(() =>
      dispatch(context, anna.id, {
        type: 'research',
        key: 'colonial',
        planet: planet.id,
      }),
    ).toThrow('Diese Forschung gibt es in dieser Runde nicht.');
    expect(context.planets.home(anna.id)).toEqual(planet);
    expect(context.players.get(anna.id)).toEqual(player);
    expect(player.rq).toBeNull();
  });
});

describe('a mission the round no longer offers (#375)', () => {
  it('refuses a hold after Wache stellen was switched off, and keeps ships and fleets', () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna', { research: { computer: 5 } });
    addUser(context, 'Bert');
    addPlanet(context, anna.id, {
      g: 1,
      s: 1,
      p: 5,
      ships: { ['lf']: 20 },
      ['res']: rich,
    });
    addPlanet(context, 'u_Bert', { g: 1, s: 2, p: 1 });
    settings(context, { roundHoldOn: 1 });
    expect(load(context, anna.id)).toBeTruthy();
    settings(context, { roundHoldOn: 0 });
    const home = context.planets.home(anna.id)!;
    expect(() =>
      dispatch(context, anna.id, {
        type: 'send',
        planet: home.id,
        mission: 'hold',
        ships: { ['lf']: 2 },
        to: { g: 1, s: 2, p: 1 },
        ['pct']: 10,
        cargo: {},
        hold: 2,
      }),
    ).toThrow(HOLD_OFF_REFUSAL);
    expect(context.planets.home(anna.id)).toEqual(home);
    expect(context.fleets.all()).toEqual([]);
  });
});
