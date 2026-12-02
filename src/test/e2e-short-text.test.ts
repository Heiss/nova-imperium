// A short word in `getByText('…')` matches inside other texts, and a random
// name of the E2E tests (`uniqueName`) can contain it: „Absenderineuk83b“
// holds „neu“ and made `getByText('neu')` hit three elements (#630). So a
// text of fewer than five letters in `getByText` is matched `exact: true`.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SHORT = /getByText\(\s*(['"`])([^'"`]{1,4})\1\s*\)/g;

function specs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? specs(path.join(dir, e.name))
      : e.name.endsWith('.ts')
        ? [path.join(dir, e.name)]
        : [],
  );
}

/** Every `getByText` of a short word without `exact: true`, as `file: text`. */
export function shortTexts(source: string, file: string): string[] {
  return [...source.matchAll(SHORT)].map((m) => `${file}: ${m[2]}`);
}

describe('the E2E locators by a short text (#630)', () => {
  it('finds a short text without exact, and leaves one with exact or a longer one', () => {
    expect(shortTexts("page.getByText('neu')", 'a.ts')).toEqual(['a.ts: neu']);
    expect(shortTexts('page.getByText( "Ja" )', 'a.ts')).toEqual(['a.ts: Ja']);
    expect(
      shortTexts("page.getByText('neu', { exact: true })", 'a.ts'),
    ).toEqual([]);
    expect(shortTexts("page.getByText('Neues')", 'a.ts')).toEqual([]);
    expect(
      shortTexts("page.getByText('Neues', { exact: true })", 'a.ts'),
    ).toEqual([]);
  });

  it('are exact in every spec and helper of e2e/', () => {
    const found = specs('e2e').flatMap((file) =>
      shortTexts(readFileSync(file, 'utf8'), file),
    );
    expect(found).toEqual([]);
  });
});
