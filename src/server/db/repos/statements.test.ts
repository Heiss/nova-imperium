// The statements of the repositories are compiled once for the life of the
// database (#480, D1; owner, 2026-11-28): `better-sqlite3` compiles the SQL
// text again at every `prepare`, which was 1,830 compilations and about 27 of
// the 38 ms of one `stateFor` (the audit of 2026-11-28).
import Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import { addPlanet, addUser, testCtx } from '../../test-helpers.ts';
import { stateFor } from '../../game/state.ts';
import { withKeptStatements } from './kept-statements.ts';
import { repository as friendsModule } from './friends.ts';
import { repositories } from './index.ts';
import { once } from './rows.ts';

/** A context on a database whose `prepare` the test counts, without the cache of the tests. */
function counted() {
  const context = testCtx(Date.UTC(2026, 11, 1, 12, 0, 0));
  for (let index = 0; index < 4; index++) {
    const user = addUser(context, `Player${index}`);
    addPlanet(context, user.id, { g: 1, s: index + 1, p: 5 });
    addPlanet(context, user.id, { g: 1, s: index + 1, p: 6 });
  }
  // The cache of the tests would hide the compilations.
  context.statements.off();
  const prepared = vi.spyOn(context.db, 'prepare');
  return { context, prepared };
}

describe('the statements of the repositories (#480, D1)', () => {
  it('are compiled once: the second read of the same data compiles none', () => {
    const { context, prepared } = counted();
    context.planets.all();
    context.players.all();
    const first = prepared.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    context.planets.all();
    context.players.all();
    expect(prepared.mock.calls.length).toBe(first);
  });

  it('keep what a statement is switched to, for the calls that switch it (pluck)', () => {
    const { context } = counted();
    const anna = context.players.byName('Player0')!;
    // Twice, so the second call uses the kept statement.
    for (let round = 0; round < 2; round++) {
      expect(context.planets.get(`p1_1_5`)?.owner).toBe(anna.id);
      expect(context.planets.all().length).toBe(8);
      expect(context.players.all().length).toBe(4);
    }
  });

  it('compile hardly anything for the state of a player, after the first', () => {
    const { context, prepared } = counted();
    const user = context.players.byName('Player0')!;
    stateFor(context, user);
    const first = prepared.mock.calls.length;
    prepared.mockClear();
    stateFor(context, user);
    // The SQL outside the repositories (`ctx.db`, #480 D7) is not covered here.
    const second = prepared.mock.calls.length;
    expect({ first, second }).toMatchObject({ second: expect.any(Number) });
    expect(second).toBeLessThan(first / 4);
  });
});

describe('a statement kept for a mode (review of #699)', () => {
  const QUERY = 'SELECT 1 AS first, 2 AS second';

  it('does not change for the other callers when a call chains another mode on it', () => {
    const connection = new Database(':memory:');
    const view = withKeptStatements(connection);
    const plucked = view.prepare(QUERY).pluck();
    expect(plucked.get()).toBe(1);
    // The chain answers a statement of its own ...
    const rawRows = plucked.raw();
    expect(rawRows).not.toBe(plucked);
    expect(rawRows.get()).toEqual([1, 2]);
    // ... and the kept ones stay what they were.
    expect(plucked.get()).toBe(1);
    expect(view.prepare(QUERY).pluck().get()).toBe(1);
    expect(view.prepare(QUERY).get()).toEqual({ first: 1, second: 2 });
    expect(view.prepare(QUERY).raw().get()).toEqual([1, 2]);
    connection.close();
  });

  it('answers a statement of its own for a toggle with an argument and for bind', () => {
    const connection = new Database(':memory:');
    const view = withKeptStatements(connection);
    const query = 'SELECT ? AS first, 2 AS second';
    const kept = view.prepare(query).pluck();
    const widened = kept.pluck(false);
    expect(widened).not.toBe(kept);
    expect(widened.get(7)).toEqual({ first: 7, second: 2 });
    expect(kept.get(7)).toBe(7);
    const bound = kept.bind(9);
    expect(bound).not.toBe(kept);
    expect(bound.get()).toBe(9);
    expect(kept.get(7)).toBe(7);
    connection.close();
  });
});

describe('the limit of the kept texts (#699)', () => {
  it('keeps no more texts than the limit; a text beyond it is compiled for the call and works', () => {
    const connection = new Database(':memory:');
    const prepared = vi.spyOn(connection, 'prepare');
    const view = withKeptStatements(connection, 2);
    const queries = ['SELECT 1', 'SELECT 2', 'SELECT 3'];
    for (const query of queries) view.prepare(query);
    expect(prepared).toHaveBeenCalledTimes(3);
    for (const query of queries) view.prepare(query);
    // The two kept texts are not compiled again; the third is, every time.
    expect(prepared).toHaveBeenCalledTimes(4);
    const beyond = view.prepare('SELECT 3 AS value');
    expect(beyond.pluck().get()).toBe(3);
    expect(beyond.raw().get()).toEqual([3]);
    expect(view.prepare('SELECT 3 AS value').get()).toEqual({ value: 3 });
    expect(view.prepare('SELECT 1').pluck().get()).toBe(1);
    connection.close();
  });
});

describe('the statements a repository prepares itself (#700)', () => {
  it('are made on first use, once', () => {
    const make = vi.fn(() => ({ made: true }));
    const statement = once(make);
    expect(make).not.toHaveBeenCalled();
    expect(statement()).toBe(statement());
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('prepare nothing when the repositories are made, also on a database without their tables', () => {
    const connection = new Database(':memory:');
    const prepared = vi.spyOn(connection, 'prepare');
    const made = repositories(connection);
    expect(Object.keys(made).length).toBeGreaterThan(10);
    expect(prepared).not.toHaveBeenCalled();
    connection.close();
  });

  it('are prepared once for any number of calls', () => {
    const connection = new Database(':memory:');
    connection.exec(
      'CREATE TABLE friendships (requester TEXT, addressee TEXT, status TEXT)',
    );
    const prepared = vi.spyOn(connection, 'prepare');
    // On the connection itself, not on the view that keeps statements by text.
    const friends = friendsModule.make(connection);
    for (let round = 0; round < 5; round++) friends.links('u_Anna');
    expect(prepared).toHaveBeenCalledTimes(1);
    connection.close();
  });
});
