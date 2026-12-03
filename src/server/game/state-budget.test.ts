// The budget of a state build (#555; owner, 2026-12-01): what one `stateFor`
// costs in a fixed synthetic universe, against `budgets.json`. The counts of
// the statements prepared and run and of the planets and research settled are
// the same on any machine and gate exactly: more than the budget is red. The
// milliseconds depend on the machine and gate only with a wide margin [V].
// The universe is the one of the audit of 2026-11-28 (#480): 20 players with
// 9 planets each, without fleets, reports or chat; the heavier one (owner,
// 2026-12-01) adds what the audit did not measure [V: the sizes]: a guild of
// 10 with 200 chat messages, 5 fleets of every player in flight to the next
// one, 50 reports of the first player and 100 private messages of his.
import Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import {
  readBudgets,
  type StateCost,
  stateLoose,
} from '../../../scripts/budgets.ts';
import type { Fleet } from '../../core/types.ts';
import type { User } from '../db/repos/players.ts';
import { addPlanet, addUser, testCtx, type TestCtx } from '../test-helpers.ts';
import { stateFor } from './state.ts';

const settles = vi.hoisted(() => ({ n: 0 }));

// Every settle of a planet or of research, wherever the server calls it.
vi.mock('../../core/settle.ts', async (original) => {
  const m = await original<typeof import('../../core/settle.ts')>();
  return {
    ...m,
    settle: (...a: Parameters<typeof m.settle>) => {
      settles.n++;
      return m.settle(...a);
    },
    settleR: (...a: Parameters<typeof m.settleR>) => {
      settles.n++;
      return m.settleR(...a);
    },
  };
});

/** How far the milliseconds may be above their budget: a slow or loaded machine [V]. */
const TIME_MARGIN = 5;
/** The time is the median of 5 runs (owner, 2026-12-01). */
const RUNS = 5;

type Statement = Record<string, (...a: unknown[]) => unknown>;

const PLAYERS = 20;

/** A transport of `from` to the first planet of the next player, in flight. */
function fleet(ctx: TestCtx, from: number, n: number): Fleet {
  const to = (from % PLAYERS) + 1;
  const now = ctx.now();
  return {
    id: `f${from}_${n}`,
    owner: `u_P${from}`,
    from: `p1_${from}_1`,
    fromC: { g: 1, s: from, p: 1 },
    to: `p1_${to}_1`,
    toC: { g: 1, s: to, p: 1 },
    mission: 'transport',
    ships: { sc: 2 + n },
    cargo: { m: 100, c: 50, d: 0 },
    dep: now - 1000,
    arr: now + 3_600_000 * (n + 1),
    ret: now + 7_200_000 * (n + 1),
    state: 'out',
    recalled: false,
    fuel: 10,
  };
}

/** What the audit did not measure: a guild with its chat, fleets, reports and private messages. */
function heavier(ctx: TestCtx): void {
  ctx.guilds.create('g1', 'BDG', 'Budget', 'Die Gilde des Budgets.', 'u_P1');
  for (let i = 2; i <= 10; i++) {
    ctx.guilds.apply(`u_P${i}`, 'g1');
    ctx.guilds.accept(`u_P${i}`);
  }
  for (let k = 0; k < 200; k++)
    ctx.guilds.addChat(
      'g1',
      `u_P${(k % 10) + 1}`,
      ctx.now() - k,
      `Nachricht ${k}`,
    );
  for (let i = 1; i <= PLAYERS; i++)
    for (let n = 0; n < 5; n++) ctx.fleets.save(fleet(ctx, i, n));
  for (let k = 0; k < 50; k++)
    ctx.reports.addReport(
      'u_P1',
      {
        id: `r${k}`,
        time: ctx.now() - k,
        type: 'info',
        title: `Bericht ${k}`,
        text: `Der Text des Berichts ${k}.`,
      },
      100,
    );
  for (let k = 0; k < 100; k++) {
    const other = `u_P${(k % (PLAYERS - 1)) + 2}`;
    const [from, to] = k % 2 ? ['u_P1', other] : [other, 'u_P1'];
    ctx.privateMessages.add(from, to, ctx.now() - k, `Hallo ${k}`);
  }
}

/**
 * The statements run, by every statement of every connection: the repositories
 * keep their statements for the life of the database (#480, D1), so a
 * statement made before the count starts runs inside it too and is counted
 * by the prototype, not by the statement.
 */
const run = vi.hoisted(() => ({ count: 0 }));

const counting = new Database(':memory:');
const statementPrototype = Object.getPrototypeOf(
  counting.prepare('SELECT 1'),
) as Record<string, (...args: unknown[]) => unknown>;
counting.close();
for (const name of ['run', 'get', 'all', 'iterate']) {
  const call = statementPrototype[name]!;
  statementPrototype[name] = function (
    this: { source: string },
    ...args: unknown[]
  ) {
    // The control of a transaction is no statement of the code under test.
    if (!/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i.test(this.source))
      run.count++;
    return call.apply(this, args);
  };
}

/** The universe, with the statements of the repositories as in the server, and counted. */
function universe(heavy = false): {
  ctx: TestCtx;
  user: User;
  cost: () => StateCost;
} {
  const ctx = testCtx(1_000_000_000);
  for (let i = 1; i <= PLAYERS; i++) {
    addUser(ctx, `P${i}`);
    for (let p = 1; p <= 9; p++) addPlanet(ctx, `u_P${i}`, { g: 1, s: i, p });
  }
  if (heavy) heavier(ctx);
  ctx.statements.off();
  const db = ctx.db as unknown as { prepare: (sql: string) => Statement };
  const real = db.prepare.bind(db);
  const n = { prepares: 0 };
  db.prepare = (sql) => {
    n.prepares++;
    return real(sql);
  };
  const cost = (): StateCost => ({
    ...n,
    statements: run.count,
    settles: settles.n,
  });
  return { ctx, user: ctx.players.get('u_P1')!, cost };
}

/** What one state build costs, after one that warms up. */
function costOf(shown: string | undefined, heavy = false): StateCost {
  const { ctx, user, cost } = universe(heavy);
  stateFor(ctx, user, undefined, undefined, shown);
  const before = cost();
  stateFor(ctx, user, undefined, undefined, shown);
  const after = cost();
  return {
    prepares: after.prepares - before.prepares,
    statements: after.statements - before.statements,
    settles: after.settles - before.settles,
  };
}

/** The median of a few state builds with a shown system, in milliseconds (owner, 2026-12-01). */
function median(heavy = false): number {
  const { ctx, user } = universe(heavy);
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    stateFor(ctx, user, undefined, undefined, '1:2');
    times.push(performance.now() - t0);
  }
  return times.sort((a, b) => a - b)[Math.floor(RUNS / 2)]!;
}

describe('the budget of a state build (#555)', () => {
  const budget = readBudgets().state;

  it('prepares, runs and settles no more than its budget', () => {
    const plain = costOf(undefined);
    const shown = costOf('1:2');
    const heavy = costOf('1:2', true);
    // The numbers for budgets.json when a change lowers them.
    console.log(JSON.stringify({ plain, shown, heavy }));
    expect(plain.prepares).toBeLessThanOrEqual(budget.plain.prepares);
    expect(plain.statements).toBeLessThanOrEqual(budget.plain.statements);
    expect(plain.settles).toBeLessThanOrEqual(budget.plain.settles);
    expect(shown.prepares).toBeLessThanOrEqual(budget.shown.prepares);
    expect(shown.statements).toBeLessThanOrEqual(budget.shown.statements);
    expect(shown.settles).toBeLessThanOrEqual(budget.shown.settles);
    expect(heavy.prepares).toBeLessThanOrEqual(budget.heavy.prepares);
    expect(heavy.statements).toBeLessThanOrEqual(budget.heavy.statements);
    expect(heavy.settles).toBeLessThanOrEqual(budget.heavy.settles);
    // A budget that is too loose fails like one that is too tight: the counts
    // are exact (review of #652).
    expect(stateLoose({ plain, shown, heavy }, budget)).toEqual([]);
    // A shown system costs more than none, the heavier universe more again.
    expect(shown.statements).toBeGreaterThan(plain.statements);
    expect(heavy.statements).toBeGreaterThan(shown.statements);
  });

  it('takes no more than its milliseconds, with a wide margin', () => {
    const ms = median();
    const heavyMs = median(true);
    console.log(
      `stateFor with a shown system: ${ms.toFixed(1)} ms, in the heavier universe ${heavyMs.toFixed(1)} ms (median of ${RUNS})`,
    );
    expect(ms).toBeLessThanOrEqual(budget.ms * TIME_MARGIN);
    expect(heavyMs).toBeLessThanOrEqual(budget.heavyMs * TIME_MARGIN);
  }, 60_000);
});
