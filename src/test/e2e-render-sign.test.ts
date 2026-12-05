// A test learns of a render only from what the page shows (#368; owner,
// 2026-11-30). Marking a node and waiting for its replacement as the sign of
// a render hid the bug of #352 and broke when #353, #359 and #361 kept the
// nodes. `pollRender` of `e2e/helpers.ts` is the way. A case that needs the
// old pattern for a view that is still mounted anew goes into ALLOWED with its
// reason; one does today (the box of the play time).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** `file` to the reason it may still wait on a replaced node. */
const ALLOWED: Record<string, string> = {
  'e2e/playtime.spec.ts':
    'the box of „Hilfe & Optionen“ is drawn anew by „Aktualisieren“; the marked cell is the only sign that the new answer is in',
};

const OLD_PATTERN = [
  /\bwaitFor(?:Replaced|Redraw)\b/,
  /\bdataset\.mark\b/,
  /\[data-mark\b/,
  /setAttribute\(\s*['"`]data-mark['"`]/,
];

function specs(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? specs(path.join(folder, entry.name))
      : entry.name.endsWith('.ts')
        ? [path.join(folder, entry.name)]
        : [],
  );
}

/** The lines of `source` that mark a node or wait on its replacement, as `file:line`. */
export function replacedWaits(source: string, file: string): string[] {
  return source
    .split('\n')
    .flatMap((line, index) =>
      OLD_PATTERN.some((pattern) => pattern.test(line))
        ? [`${file}:${index + 1}`]
        : [],
    );
}

describe('the E2E wait for a render (#368)', () => {
  it('finds a marked node and a wait for its replacement', () => {
    expect(
      replacedWaits('await waitForReplaced(page, "#a", act);', 'a.ts'),
    ).toEqual(['a.ts:1']);
    expect(
      replacedWaits('await waitForRedraw(page, "a", act);', 'a.ts'),
    ).toEqual(['a.ts:1']);
    expect(replacedWaits('el.dataset.mark = "old";', 'a.ts')).toEqual([
      'a.ts:1',
    ]);
    expect(
      replacedWaits('x\nawait expect(page.locator("#a[data-mark]"))', 'a.ts'),
    ).toEqual(['a.ts:2']);
    expect(replacedWaits("el.setAttribute('data-mark', '1')", 'a.ts')).toEqual([
      'a.ts:1',
    ]);
  });

  it('leaves pollRender and other data attributes alone', () => {
    expect(replacedWaits('await pollRender(page, name);', 'a.ts')).toEqual([]);
    expect(replacedWaits('page.locator("[data-marker]")', 'a.ts')).toEqual([]);
    expect(replacedWaits('const marked = true;', 'a.ts')).toEqual([]);
  });

  it('is not used in any spec or helper of e2e/, but where ALLOWED names a reason', () => {
    const found = specs('e2e').flatMap((file) =>
      Object.hasOwn(ALLOWED, file)
        ? []
        : replacedWaits(readFileSync(file, 'utf8'), file),
    );
    expect(found).toEqual([]);
    for (const reason of Object.values(ALLOWED)) expect(reason).not.toBe('');
  });
});
