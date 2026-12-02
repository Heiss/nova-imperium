// The budgets of speed and size (#555): the bundle against its budget, and
// the ratchet that lets a budget only fall.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type Budgets,
  bundleFailures,
  chunkName,
  measureBundle,
  OWNER_LABEL,
  ratchetFailure,
  raises,
  readBudgets,
} from '../../scripts/budgets.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const cost = (n: number) => ({ prepares: n, statements: n, settles: n });

const budgets = (over: Partial<Budgets> = {}): Budgets => ({
  state: {
    plain: cost(10),
    shown: cost(20),
    heavy: cost(30),
    ms: 40,
    heavyMs: 80,
  },
  bundle: { 'app.js': 1000, 'assets/A.js': 100 },
  ...over,
});

describe('the bundle against its budget (#555)', () => {
  it('names a file without the hash of its chunk', () => {
    expect(chunkName('assets/LevelTable-BOhbANMq.js')).toBe(
      'assets/LevelTable.js',
    );
    expect(chunkName('assets/Lexicanum-D6gB3_e6.css')).toBe(
      'assets/Lexicanum.css',
    );
    expect(chunkName('app.js')).toBe('app.js');
    expect(chunkName('push-worker.js')).toBe('push-worker.js');
    expect(chunkName('assets/x-abcdefgh.js.map')).toBe(
      'assets/x-abcdefgh.js.map',
    );
  });

  it('measures the gzip size of every script and style of the build', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'budgets-'));
    made.push(dir);
    mkdirSync(path.join(dir, 'assets'));
    const app = 'console.log(1);'.repeat(50);
    writeFileSync(path.join(dir, 'app.js'), app);
    writeFileSync(path.join(dir, 'style.css'), 'a{}');
    writeFileSync(path.join(dir, 'app.js.map'), '{}');
    writeFileSync(path.join(dir, 'index.html'), '<p>');
    writeFileSync(path.join(dir, 'assets', 'B-12345678.js'), 'b');
    expect(measureBundle(dir)).toEqual({
      'app.js': gzipSync(app).length,
      'assets/B.js': gzipSync('b').length,
      'style.css': gzipSync('a{}').length,
    });
  });

  it('fails a file above its budget by more than 2 %, and one without a budget', () => {
    const budget = { 'app.js': 1000, 'b.js': 100 };
    expect(bundleFailures({ 'app.js': 1020, 'b.js': 50 }, budget)).toEqual([]);
    expect(bundleFailures({ 'app.js': 1021 }, budget)).toEqual([
      'app.js: 1021 bytes gzip, above its budget of 1000 (+2 %).',
    ]);
    expect(bundleFailures({ 'c.js': 5 }, budget)).toEqual([
      'c.js: 5 bytes gzip and no budget; add it to budgets.json.',
    ]);
  });
});

describe('the ratchet of the budgets (#555)', () => {
  it('finds every budget above its base', () => {
    expect(raises(budgets(), budgets())).toEqual([]);
    const up = budgets({
      state: {
        plain: { prepares: 11, statements: 10, settles: 10 },
        shown: { prepares: 20, statements: 21, settles: 22 },
        heavy: { prepares: 30, statements: 30, settles: 31 },
        ms: 41,
        heavyMs: 81,
      },
      bundle: { 'app.js': 1001, 'assets/A.js': 99 },
    });
    expect(raises(up, budgets())).toEqual([
      'state.plain.prepares rises from 10 to 11.',
      'state.shown.statements rises from 20 to 21.',
      'state.shown.settles rises from 20 to 22.',
      'state.heavy.settles rises from 30 to 31.',
      'state.ms rises from 40 to 41.',
      'state.heavyMs rises from 80 to 81.',
      'bundle app.js rises from 1000 to 1001.',
    ]);
    expect(
      raises(
        budgets({ state: { ...budgets().state, plain: cost(9) } }),
        budgets(),
      ),
    ).toEqual([]);
    // A base from before the heavier universe has no budget for it: no raise.
    const before = budgets();
    const old = {
      ...before,
      state: { plain: before.state.plain, shown: before.state.shown, ms: 40 },
    } as unknown as Budgets;
    expect(raises(budgets(), old)).toEqual([]);
  });

  it('takes a new file while the bundle as a whole does not grow', () => {
    const split = { 'app.js': 800, 'assets/A.js': 100, 'assets/B.js': 200 };
    expect(raises(budgets({ bundle: split }), budgets())).toEqual([]);
    const more = { ...split, 'assets/B.js': 201 };
    expect(raises(budgets({ bundle: more }), budgets())).toEqual([
      'the bundle in total rises from 1100 to 1101.',
    ]);
    // A removed file is no raise.
    expect(raises(budgets({ bundle: { 'app.js': 1000 } }), budgets())).toEqual(
      [],
    );
  });

  it('lets the owner raise a budget, and passes without a base', () => {
    const up = budgets({ bundle: { 'app.js': 1001, 'assets/A.js': 100 } });
    expect(ratchetFailure(up, budgets(), [])).toBe(
      'bundle app.js rises from 1000 to 1001. A budget may only fall; raising it needs the owner (label owner-review).',
    );
    expect(ratchetFailure(up, budgets(), ['x', OWNER_LABEL])).toBeNull();
    const two = budgets({ bundle: { 'app.js': 1001, 'assets/A.js': 101 } });
    expect(ratchetFailure(two, budgets(), [])).toMatch(
      /^bundle app\.js rises from 1000 to 1001\. bundle assets\/A\.js rises from 100 to 101\. A budget/,
    );
    expect(ratchetFailure(up, undefined, [])).toBeNull();
    expect(ratchetFailure(budgets(), budgets(), [])).toBeNull();
  });

  it('has a budget for both state builds and the files of the build', () => {
    const real = readBudgets();
    for (const kind of [real.state.plain, real.state.shown, real.state.heavy])
      expect(Object.keys(kind).sort()).toEqual([
        'prepares',
        'settles',
        'statements',
      ]);
    expect(real.state.ms).toBeGreaterThan(0);
    expect(real.state.heavyMs).toBeGreaterThan(0);
    expect(real.bundle['app.js']).toBeGreaterThan(0);
  });
});
