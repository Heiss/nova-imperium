// The statements of the repositories are compiled once for the life of the
// database (#480, D1; owner, 2026-11-28): `better-sqlite3` compiles the SQL
// text again at every `prepare`, which was 1,830 compilations and about 27 of
// the 38 ms of one `stateFor` (the audit of 2026-11-28).
import { describe, expect, it, vi } from 'vitest';
import { addPlanet, addUser, testCtx } from '../../test-helpers.ts';
import { stateFor } from '../../game/state.ts';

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
