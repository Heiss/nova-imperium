// The restricted-* rules of ESLint are one rule each: a config block that sets
// one for a file REPLACES the options of every earlier block (#552, review of
// #559 and #592: the clock list dropped the HTML sinks, the e2e list dropped
// the other one). This gate asks, for every tracked file and every such rule,
// that the effective options hold every option entry of every block whose
// files/ignores match the file, so no block can silently drop another's.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const RULES = [
  'no-restricted-syntax',
  'no-restricted-globals',
  'no-restricted-properties',
  'no-restricted-imports',
] as const;

type Block = Record<string, unknown> & {
  rules?: Record<string, unknown>;
};

/** The option entries of a rule setting: paths and patterns of an object count one by one. */
function entries(setting: unknown): string[] {
  if (!Array.isArray(setting)) return [];
  return setting.slice(1).flatMap((option: unknown) => {
    const list =
      option !== null && typeof option === 'object' && !Array.isArray(option)
        ? (
            (option as { paths?: unknown[]; patterns?: unknown[] }).paths ?? []
          ).concat((option as { patterns?: unknown[] }).patterns ?? [])
        : [];
    const parts = list.length > 0 ? list : [option];
    return parts.map((part) => JSON.stringify(part));
  });
}

// A JavaScript module: loaded by its URL, as the name ratchet does.
const config = (
  (await import(pathToFileURL('eslint.config.js').href)) as {
    default: Block[];
  }
).default;

const blocks = config.filter((block) =>
  RULES.some((rule) => block.rules?.[rule] !== undefined),
);
const globalIgnores = config.filter(
  (block) => block.ignores && Object.keys(block).length === 1,
);

const files = execFileSync('git', ['ls-files', '-z'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\0')
  .filter((file) => /\.(ts|js|mjs|cjs)$/.test(file));

const full = new ESLint();
/** One ESLint per block: only that block (and the global ignores) is in force. */
const alone = blocks.map(
  (block) =>
    new ESLint({
      overrideConfigFile: true,
      overrideConfig: [...globalIgnores, block] as never,
    }),
);

const rulesOf = async (linter: ESLint, file: string) =>
  (
    (await linter.calculateConfigForFile(file)) as
      { rules?: Record<string, unknown> } | undefined
  )?.rules ?? {};

/** What the effective options of a file lack of the options one block gives it. */
function lost(
  file: string,
  index: number,
  effective: Record<string, unknown>,
  own: Record<string, unknown>,
): string[] {
  return RULES.filter((rule) => own[rule] !== undefined).flatMap((rule) => {
    const have = new Set(entries(effective[rule]));
    const missing = entries(own[rule]).filter((entry) => !have.has(entry));
    return missing.length === 0
      ? []
      : [
          `${file}: ${rule} of config block ${String(blocks[index]?.files ?? index)} lost ${missing.length} option(s) in the effective config`,
        ];
  });
}

describe('the options of the restricted-* rules', () => {
  it('read the config blocks that set them', () => {
    expect(blocks.length).toBeGreaterThan(1);
    expect(entries(['error', { a: 1 }, 'x'])).toEqual(['{"a":1}', '"x"']);
    expect(entries(['error', { paths: ['a', 'b'], patterns: ['c'] }])).toEqual([
      '"a"',
      '"b"',
      '"c"',
    ]);
    expect(entries('off')).toEqual([]);
  });

  it('hold, for every tracked file, every entry of every block that applies to it', async () => {
    const dropped: string[] = [];
    for (const file of files) {
      const effective = await rulesOf(full, file);
      if (Object.keys(effective).length === 0) continue; // ignored by eslint
      for (const [index, linter] of alone.entries())
        dropped.push(
          ...lost(file, index, effective, await rulesOf(linter, file)),
        );
    }
    expect(dropped).toEqual([]);
  }, 300_000);
});
