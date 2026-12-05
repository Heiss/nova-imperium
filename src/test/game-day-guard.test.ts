// Every day that the game counts changes at 00:05 UTC (#517; owner,
// 2026-11-30): `gameDayOf` of `src/core/game-day.ts` is the one function. A
// production file that cuts a time into UTC days by hand (`Math.floor(t / DAY)`,
// `t - (t % DAY)`) fails here, unless ALLOWED names why it may.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** `file` to the reason it still cuts days at 00:00 UTC; none does today. */
const ALLOWED: Record<string, string> = {};

const BY_HAND = [
  /Math\.floor\([^)]*\/\s*(?:DAY|DAY_MS|86_?400_?000)\b/,
  /%\s*(?:DAY|DAY_MS|86_?400_?000)\b/,
];

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory())
      return entry.name === 'test' || entry.name === 'migrations'
        ? []
        : sources(file);
    return /\.(ts|svelte)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)
      ? [file]
      : [];
  });
}

/** The lines of `source` that cut a time into UTC days by hand, as `file:line`. */
export function dayCutsByHand(source: string, file: string): string[] {
  return source
    .split('\n')
    .flatMap((line, index) =>
      BY_HAND.some((pattern) => pattern.test(line))
        ? [`${file}:${index + 1}`]
        : [],
    );
}

describe('the day of the game (#517)', () => {
  it('finds a day cut by hand and leaves the shared function alone', () => {
    expect(dayCutsByHand('const d = Math.floor(t / DAY);', 'a.ts')).toEqual([
      'a.ts:1',
    ]);
    expect(dayCutsByHand('x\nconst d = t - (t % DAY_MS);', 'a.ts')).toEqual([
      'a.ts:2',
    ]);
    expect(dayCutsByHand('const d = t % 86_400_000;', 'a.ts')).toEqual([
      'a.ts:1',
    ]);
    expect(dayCutsByHand('const d = gameDayOf(t);', 'a.ts')).toEqual([]);
    expect(dayCutsByHand('const h = Math.floor(t / HOUR);', 'a.ts')).toEqual(
      [],
    );
  });

  it('is cut by hand in no production file, but where ALLOWED names a reason', () => {
    const found = sources('src')
      .filter((file) => !file.endsWith('src/core/game-day.ts'))
      .filter((file) => !Object.hasOwn(ALLOWED, file))
      .flatMap((file) => dayCutsByHand(readFileSync(file, 'utf8'), file));
    expect(found).toEqual([]);
  });
});
