// The rule of the clock (#552, owner, 2026-12-01): a test and what it uses do
// not read the real clock. The lint rule must catch every form of the read and
// cover every file a test draws on, not only `Date.now()` in a `*.test.ts`
// (review of #559).
import { execFileSync } from 'node:child_process';
import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

/** The options of `no-restricted-syntax` that apply to a file of the repository. */
async function restricted(file: string): Promise<unknown[]> {
  const config = (await eslint.calculateConfigForFile(file)) as {
    rules?: Record<string, unknown>;
  };
  const rule = config.rules?.['no-restricted-syntax'];
  return Array.isArray(rule) ? rule.slice(1) : [];
}

/** The messages the rule reports for a piece of code. */
function reports(options: unknown[], code: string): string[] {
  const linter = new Linter();
  return linter
    .verify(code, [
      { rules: { 'no-restricted-syntax': ['error', ...options] } },
    ])
    .map((m) => m.message);
}

const FORMS: [string, string][] = [
  ['new Date()', 'const a = new Date();'],
  ['Date.now()', 'const a = Date.now();'],
  ['globalThis.Date.now()', 'const a = globalThis.Date.now();'],
  ['Date["now"]()', "const a = Date['now']();"],
  ['globalThis.Date["now"]()', "const a = globalThis.Date['now']();"],
  ['a reference to Date.now', 'const read = Date.now;'],
  ['a destructured now', 'const { now } = Date;'],
  ['a destructured now of globalThis.Date', 'const { now } = globalThis.Date;'],
  ['new globalThis.Date()', 'const a = new globalThis.Date();'],
  ['Date() as a string', 'const a = Date();'],
  ['Reflect.construct(Date, [])', 'const a = Reflect.construct(Date, []);'],
  ['Reflect.construct(Date)', 'const a = Reflect.construct(Date);'],
];

const OK = [
  'const a = new Date(0);',
  "const a = new Date('2026-12-02T00:00:00Z');",
  'const a = Date.UTC(2026, 11, 2);',
  'const a = Date.parse(text);',
  'const a = Reflect.construct(Date, [0]);',
  'const a = clock.now();',
  'const a = other.Date.now2();',
];

describe('the rule of the clock in tests (#552)', () => {
  it.each(FORMS)('reports %s', async (_name, code) => {
    const options = await restricted('src/server/a.test.ts');
    expect(reports(options, code), code).not.toEqual([]);
  });

  it.each(OK)('lets %s pass', async (code) => {
    const options = await restricted('src/server/a.test.ts');
    expect(reports(options, code), code).toEqual([]);
  });

  it.each([
    'src/server/a.test.ts',
    'src/client/logic/a.test.ts',
    'src/test/http.ts',
    'src/test/fixed-clock.ts',
    'src/server/test-helpers.ts',
    'e2e/helpers.ts',
    'e2e/buildings.spec.ts',
  ])('applies to %s', async (file) => {
    const options = await restricted(file);
    expect(reports(options, 'const a = Date.now();'), file).not.toEqual([]);
  });

  it.each(['src/server/game/state.ts', 'src/client/logic/clock.ts'])(
    'leaves the code of the game alone: %s',
    async (file) => {
      const options = await restricted(file);
      expect(reports(options, 'const a = Date.now();'), file).toEqual([]);
    },
  );
});

describe('the clock block keeps every other rule of the files it covers (review of #559)', () => {
  // `no-restricted-syntax` is one rule: the last block that sets it replaces
  // the options of an earlier one. A file that the block of the HTML sinks
  // (#623) and the block of the clock both cover must keep both lists.
  const helpers = execFileSync('git', ['ls-files', 'src/**/test-helpers.ts'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);

  it('finds the helpers of the tests it covers', () => {
    expect(helpers).toContain('src/server/test-helpers.ts');
  });

  it.each(helpers)('keeps every sink selector for %s', async (file) => {
    // A file of the game that the sink block covers and the clock block does not.
    const sinks = await restricted('src/server/game/state.ts');
    expect(sinks.length).toBeGreaterThan(0);
    const effective = JSON.stringify(await restricted(file));
    for (const selector of sinks)
      expect(effective, JSON.stringify(selector)).toContain(
        JSON.stringify(selector).slice(1, -1),
      );
  });
});

describe('the block of the client network keeps the sink selectors of the files it covers (#560, #623)', () => {
  it('keeps every sink selector, and adds its own, for the code of the client', async () => {
    const sinks = await restricted('src/server/game/state.ts');
    const client = JSON.stringify(
      await restricted('src/client/logic/format.ts'),
    );
    for (const selector of sinks)
      expect(client, JSON.stringify(selector)).toContain(
        JSON.stringify(selector).slice(1, -1),
      );
    expect(client).toContain('MemberExpression[computed=true]');
  });
});
