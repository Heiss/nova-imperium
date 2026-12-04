// The distinct SQL texts of a played session (#480, D1; owner, 2026-12-03:
// the cache of the statements by text of #699 stays, on the condition that a
// check counts the distinct texts and bounds their growth). A text that is
// built per input would give the cache one entry per input, so two things are
// checked on a fixed session (a login, looks, orders, a demolition, a claim, a
// tick, the state of every player):
//
//   - the number of distinct texts does not depend on the amount of data: a
//     session of 2 players and one of 8 prepare the same texts;
//   - the number is the one of `budgets.json` (`sql.texts`): more is red, and
//     fewer is red too, so the budget stays exact; it may only fall (the
//     ratchet of scripts/budgets.ts), and a rise needs the owner.
//
// No name shorter than four characters (the ratchet of #546).
import Database from 'better-sqlite3';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readBudgets } from '../../../../scripts/budgets.ts';
import { sessionUser, startSession } from '../../auth.ts';
import { runAction } from '../../game/dispatch.ts';
import { tick } from '../../game/arrival.ts';
import { stateFor } from '../../game/state.ts';
import {
  addPlanet,
  addUser,
  setClock,
  testConfig,
  testCtx,
} from '../../test-helpers.ts';

const ONE_DAY = 86_400_000;
const MORNING = 20 * ONE_DAY + 5 * 60_000 + 1000;

/** The texts prepared on any connection while `work` runs. */
function textsOf(work: () => void): Set<string> {
  const texts = new Set<string>();
  const prepare = Database.prototype.prepare;
  const spied = vi
    .spyOn(Database.prototype, 'prepare')
    .mockImplementation(function (this: Database.Database, source: string) {
      texts.add(source);
      return prepare.call(this, source);
    });
  try {
    work();
  } finally {
    spied.mockRestore();
  }
  return texts;
}

type PlanetFields = NonNullable<Parameters<typeof addPlanet>[2]>;

/** An object from pairs of a key and a value, and levels by name: the keys of the game's own objects are built from strings. */
const fields = (...pairs: [string, unknown][]): Record<string, unknown> =>
  Object.fromEntries(pairs);
const levels = (...pairs: [string, number][]): Record<string, number> =>
  Object.fromEntries(pairs);

/** A session of `players` players: they log in, look, build, claim, and the clock runs. */
function session(players: number): void {
  const game = testCtx(MORNING);
  const config = testConfig();
  const names = [...Array(players).keys()].map((index) => `Spieler${index}`);
  const tokens = names.map((name, index) => {
    const user = addUser(game, name, { research: { comb: 1 } });
    addPlanet(
      game,
      user.id,
      fields(
        ['g', 1],
        ['s', index + 1],
        ['p', 5],
        ['b', levels(['yard', 1], ['metal', 3])],
        ['res', levels(['m', 1e9], ['c', 1e9], ['d', 1e9])],
      ) as PlanetFields,
    );
    return startSession(game, config, user.id);
  });
  for (let round = 0; round < 2; round++) {
    for (const [index, name] of names.entries()) {
      const user = game.players.get(`u_${name}`)!;
      sessionUser(game, tokens[index]);
      stateFor(game, user);
      runAction(game, user.id, order(2));
      runAction(game, user.id, { type: 'demolish', ['key']: 'metal' } as never);
      runAction(game, user.id, { type: 'claimDailyReward' });
      runAction(game, user.id, { type: 'read' });
    }
    setClock(game, game.now() + ONE_DAY);
    tick(game);
  }
}

/** An order of the shipyard. */
const order = (count: number) =>
  ({ type: 'order', ['key']: 'lf', ['n']: count }) as never;

describe('the distinct SQL texts of a session (#699)', () => {
  // The first database of a process prepares the statements of the migrations
  // once; they are no texts of the session.
  beforeAll(() => {
    testCtx(MORNING);
  });
  afterEach(() => vi.restoreAllMocks());

  it('counts a text that is built per input once for each input', () => {
    const connection = new Database(':memory:');
    const texts = textsOf(() => {
      for (const amount of [1, 2, 3, 2])
        connection.prepare(`SELECT ${amount} AS amount`);
    });
    expect(texts.size).toBe(3);
    connection.close();
  });

  it('are the same for a small and a larger amount of data', () => {
    const small = textsOf(() => session(2));
    const larger = textsOf(() => session(8));
    expect([...larger].sort()).toEqual([...small].sort());
  });

  it('are as many as the budget says, no more and no fewer', () => {
    const found = textsOf(() => session(3)).size;
    // The number for budgets.json when a change lowers it.
    console.log(JSON.stringify({ texts: found }));
    expect(found).toBe(readBudgets().sql.texts);
  });
});
