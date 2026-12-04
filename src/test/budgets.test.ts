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
  stateLoose,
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
  image: { fullBytes: 5000, updateBytes: 500 },
  sql: { texts: 70 },
  bundle: { 'app.js': 1000, 'assets/A.js': 100 },
  ciTime: { prMinutes: 6 },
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
    expect(bundleFailures({ 'app.js': 1020, 'b.js': 99 }, budget)).toEqual([]);
    expect(bundleFailures({ 'app.js': 1021 }, budget)).toEqual([
      'app.js: 1021 bytes gzip, above its budget of 1000 (+2 %).',
    ]);
    expect(bundleFailures({ 'c.js': 5 }, budget)).toEqual([
      'c.js: 5 bytes gzip and no budget; add it to budgets.json.',
    ]);
  });
});

describe('a budget that is too loose fails like one that is too tight (review of #652)', () => {
  it('fails a file of the bundle below its budget by more than 2 %, and says how to lower it', () => {
    expect(bundleFailures({ 'app.js': 979 }, { 'app.js': 1000 })).toEqual([
      'app.js: 979 bytes gzip, below its budget of 1000 by more than 2 %: lower it with `node scripts/budgets.ts measure`.',
    ]);
    // Within the 2 % on either side: no failure.
    expect(bundleFailures({ 'app.js': 980 }, { 'app.js': 1000 })).toEqual([]);
    expect(bundleFailures({ 'app.js': 1020 }, { 'app.js': 1000 })).toEqual([]);
    expect(bundleFailures({ 'app.js': 1021 }, { 'app.js': 1000 })).toEqual([
      'app.js: 1021 bytes gzip, above its budget of 1000 (+2 %).',
    ]);
  });

  it('fails a state cost below its budget by any amount: the counts are exact', () => {
    const measured = { plain: cost(10), shown: cost(20), heavy: cost(30) };
    expect(stateLoose(measured, budgets().state)).toEqual([]);
    expect(
      stateLoose(
        { ...measured, shown: { prepares: 20, statements: 19, settles: 20 } },
        budgets().state,
      ),
    ).toEqual([
      'state.shown.statements: 19, below its budget of 20: copy the numbers state-budget.test.ts logs into budgets.json.',
    ]);
  });

  it('fails two files of the build that have one name once the hash is gone', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'budgets-'));
    made.push(dir);
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'assets/A-aaaaaaaa.js'), 'a');
    writeFileSync(path.join(dir, 'assets/A-bbbbbbbb.js'), 'b');
    expect(() => measureBundle(dir)).toThrow(
      'Two files of the build are called assets/A.js: assets/A-aaaaaaaa.js, assets/A-bbbbbbbb.js.',
    );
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
    const earlier = {
      ...before,
      state: { plain: before.state.plain, shown: before.state.shown, ms: 40 },
    } as unknown as Budgets;
    expect(raises(budgets(), earlier)).toEqual([]);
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
    expect(real.sql.texts).toBeGreaterThan(0);
    expect(real.ciTime.prMinutes).toBe(6);
  });

  it('lets the budgets of the image only fall (#484)', () => {
    expect(
      raises(
        budgets({ image: { fullBytes: 5001, updateBytes: 501 } }),
        budgets(),
      ),
    ).toEqual([
      'image.fullBytes rises from 5000 to 5001.',
      'image.updateBytes rises from 500 to 501.',
    ]);
    expect(
      raises(
        budgets({ image: { fullBytes: 4000, updateBytes: 400 } }),
        budgets(),
      ),
    ).toEqual([]);
    // A base without the budget (before #484) is no base to compare with.
    const before = budgets() as Partial<Budgets>;
    delete before.image;
    expect(raises(budgets(), before as Budgets)).toEqual([]);
  });

  it('lets the number of distinct SQL texts only fall (#699)', () => {
    expect(raises(budgets({ sql: { texts: 71 } }), budgets())).toEqual([
      'sql.texts rises from 70 to 71.',
    ]);
    expect(raises(budgets({ sql: { texts: 69 } }), budgets())).toEqual([]);
    // A base without the budget (before #699) is no base to compare with.
    const before = budgets() as Partial<Budgets>;
    delete before.sql;
    expect(raises(budgets(), before as Budgets)).toEqual([]);
  });

  it('lets the time budget of the CI only fall (#655)', () => {
    expect(raises(budgets({ ciTime: { prMinutes: 7 } }), budgets())).toEqual([
      'ciTime.prMinutes rises from 6 to 7.',
    ]);
    expect(raises(budgets({ ciTime: { prMinutes: 5 } }), budgets())).toEqual(
      [],
    );
    // A base without the budget (before #655) is no base to compare with.
    const before = budgets() as Partial<Budgets>;
    delete before.ciTime;
    expect(raises(budgets(), before as Budgets)).toEqual([]);
  });
});
