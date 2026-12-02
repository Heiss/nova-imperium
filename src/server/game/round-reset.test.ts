// What a new round clears and what it keeps (#317, owner, 2026-11-20): a test
// of the behaviour of `reset`, not a list a feature edits. Every table of the
// schema gets a marked row (found again by its rowid); after the reset the
// row is gone or it is not. A table a feature adds is seeded and checked
// without a line here: it has to be cleared or kept on purpose.
import { describe, expect, it } from 'vitest';
import type { RoundRules } from '../../core/round.ts';
import type { Db } from '../db/database.ts';
import { seedMarkers, survivors } from '../../test/schema-seed.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import { clearsOf, keptBy } from '../db/round-reset.ts';
import { ROUND_RESETS } from '../round-reset.gen.ts';
import { reset } from './admin.ts';

/** Two players with a planet, one of them in vacation, a marked row everywhere. */
function world(): { ctx: TestCtx; admin: ReturnType<typeof addUser> } {
  const ctx = testCtx();
  const admin = addUser(ctx, 'Anna', { admin: true });
  const bob = addUser(ctx, 'Bob', { vacation: 5 });
  addPlanet(ctx, admin.id);
  addPlanet(ctx, bob.id, { s: 2 });
  seedMarkers(ctx.db, admin.id);
  return { ctx, admin };
}

/** The tables `DELETE FROM x` empties during `run`, in order; a DELETE with a WHERE (one player, one planet) is left out. */
function deletes(db: Db, run: () => void): string[] {
  const seen: string[] = [];
  const note = (sql: string) => {
    for (const part of sql.split(';')) {
      const m = /^\s*DELETE FROM (\w+)\s*$/i.exec(part);
      if (m?.[1]) seen.push(m[1]);
    }
  };
  const prepare = db.prepare.bind(db);
  const exec = db.exec.bind(db);
  db.prepare = ((sql: string) => (note(sql), prepare(sql))) as Db['prepare'];
  db.exec = ((sql: string) => (note(sql), exec(sql))) as Db['exec'];
  try {
    run();
  } finally {
    // Back to the methods of the class.
    delete (db as Partial<Db>).prepare;
    delete (db as Partial<Db>).exec;
  }
  return seen;
}

const rulesOf = (guilds: boolean) => ({ guilds: guilds ? 1 : 0 }) as RoundRules;

/** The tables the declarations of the modules keep in a round; the players are the parents of the seed and not seeded. */
const declaredKept = (guilds: boolean): string[] =>
  keptBy(ROUND_RESETS, rulesOf(guilds)).filter((t) => t !== 'users');

/** The tables the declarations empty with `DELETE FROM`, in the order of their numbers. */
const declaredCleared = (guilds: boolean): string[] =>
  clearsOf(ROUND_RESETS)
    .filter((step) => step.when?.(rulesOf(guilds)) ?? true)
    .flatMap((step) => [...step.clears]);

describe('what a new round clears (#317)', () => {
  // The tables a new round left, and the order of its DELETE statements, were
  // written out before the DELETE lines moved to the modules and passed
  // unchanged after it; now the modules' declarations are checked against the
  // schema, so a new table needs no line here.
  it('keeps what the modules declare as kept and clears every other table of the schema', () => {
    const { ctx, admin } = world();
    reset(ctx, admin, {});
    expect(survivors(ctx.db)).toEqual(declaredKept(true));
    // The players stay, with fresh research, no main planet and no vacation.
    expect(ctx.players.all().map((u) => u.id)).toEqual(['u_Anna', 'u_Bob']);
    expect(ctx.players.get('u_Bob')!.vacation).toBeNull();
  });

  it('keeps the accounts, the settings and the round archive of every round', () => {
    const { ctx, admin } = world();
    reset(ctx, admin, {});
    for (const table of ['sessions', 'settings', 'rounds', 'friendships'])
      expect(survivors(ctx.db), table).toContain(table);
  });

  it('clears the reports of a player before the notice of his vacation', () => {
    const { ctx, admin } = world();
    reset(ctx, admin, {});
    expect(ctx.reports.ofPlayer('u_Anna')).toEqual([]);
    expect(ctx.reports.ofPlayer('u_Bob')).toHaveLength(1);
  });

  it('clears the guilds too when the round starts with guilds off (#191)', () => {
    const { ctx, admin } = world();
    reset(ctx, admin, { guilds: 0 });
    expect(survivors(ctx.db)).toEqual(declaredKept(false));
    expect(survivors(ctx.db)).not.toContain('guilds');
  });

  it('empties the declared tables in the order of the numbers', () => {
    const { ctx, admin } = world();
    expect(deletes(ctx.db, () => reset(ctx, admin, {}))).toEqual(
      declaredCleared(true),
    );
    const off = world();
    expect(
      deletes(off.ctx.db, () => reset(off.ctx, off.admin, { guilds: 0 })),
    ).toEqual(declaredCleared(false));
  });

  it('empties the guilds before their chats when the guilds are off', () => {
    const { ctx, admin } = world();
    const order = deletes(ctx.db, () => reset(ctx, admin, { guilds: 0 }));
    expect(order.indexOf('guilds')).toBeGreaterThan(-1);
    expect(order.indexOf('guilds')).toBeLessThan(order.indexOf('guild_chat'));
  });
});
