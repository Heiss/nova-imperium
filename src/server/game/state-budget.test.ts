// The budget of a state build (#555; owner, 2026-12-01): what one `stateFor`
// costs in a fixed synthetic universe, against `budgets.json`. The counts of
// the statements prepared and run and of the planets and research settled are
// the same on any machine and gate exactly: more than the budget is red. The
// milliseconds depend on the machine and gate only with a wide margin [V].
// The universe is the one of the audit of 2026-11-28 (#480): 20 players with
// 9 planets each, without fleets, reports or chat.
import { describe, expect, it, vi } from 'vitest';
import { readBudgets, type StateCost } from '../../../scripts/budgets.ts';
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
const RUNS = 5;

type Statement = Record<string, (...a: unknown[]) => unknown>;

/** The universe, with the statements prepared per call as in the server, and counted. */
function universe(): { ctx: TestCtx; user: User; cost: () => StateCost } {
  const ctx = testCtx(1_000_000_000);
  for (let i = 1; i <= 20; i++) {
    addUser(ctx, `P${i}`);
    for (let p = 1; p <= 9; p++) addPlanet(ctx, `u_P${i}`, { g: 1, s: i, p });
  }
  ctx.statements.off();
  const db = ctx.db as unknown as { prepare: (sql: string) => Statement };
  const real = db.prepare.bind(db);
  const n = { prepares: 0, statements: 0 };
  db.prepare = (sql) => {
    n.prepares++;
    const statement = real(sql);
    for (const run of ['run', 'get', 'all', 'iterate']) {
      const call = statement[run]!.bind(statement);
      statement[run] = (...a) => {
        n.statements++;
        return call(...a);
      };
    }
    return statement;
  };
  const cost = (): StateCost => ({ ...n, settles: settles.n });
  return { ctx, user: ctx.players.get('u_P1')!, cost };
}

/** What one state build costs, after one that warms up. */
function costOf(shown: string | undefined): StateCost {
  const { ctx, user, cost } = universe();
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

/** The fastest of a few state builds with a shown system, in milliseconds. */
function fastest(): number {
  const { ctx, user } = universe();
  let best = Infinity;
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    stateFor(ctx, user, undefined, undefined, '1:2');
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

describe('the budget of a state build (#555)', () => {
  const budget = readBudgets().state;

  it('prepares, runs and settles no more than its budget', () => {
    const plain = costOf(undefined);
    const shown = costOf('1:2');
    // The numbers for budgets.json when a change lowers them.
    console.log(JSON.stringify({ plain, shown }));
    expect(plain.prepares).toBeLessThanOrEqual(budget.plain.prepares);
    expect(plain.statements).toBeLessThanOrEqual(budget.plain.statements);
    expect(plain.settles).toBeLessThanOrEqual(budget.plain.settles);
    expect(shown.prepares).toBeLessThanOrEqual(budget.shown.prepares);
    expect(shown.statements).toBeLessThanOrEqual(budget.shown.statements);
    expect(shown.settles).toBeLessThanOrEqual(budget.shown.settles);
    // A shown system costs more than none: the universe has one to show.
    expect(shown.statements).toBeGreaterThan(plain.statements);
  });

  it('takes no more than its milliseconds, with a wide margin', () => {
    const ms = fastest();
    console.log(`stateFor with a shown system: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThanOrEqual(budget.ms * TIME_MARGIN);
  }, 30_000);
});
