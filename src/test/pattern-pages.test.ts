// Every pattern page names the checks that hold it (#546, owner,
// 2026-11-30): a section „Geprüft durch“ on each numbered page of
// okf/architecture/patterns/, and every file it names exists. The pages of
// the patterns with a ratchet name their ratchet file.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PATTERNS } from '../../scripts/pattern-checks.ts';

const FOLDER = 'okf/architecture/patterns';

/** The numbered pattern pages, by file name. */
const pages = readdirSync(FOLDER)
  .filter((file) => /^\d\d-.*\.md$/.test(file))
  .sort();

/** The section „Geprüft durch“ of a page, up to the next heading; undefined without one. */
function checkedBy(text: string): string | undefined {
  const parts = text.split(/^## Geprüft durch$/m);
  if (parts.length !== 2) return undefined;
  return parts[1]!.split(/^#/m)[0];
}

/** The files a section names: the code spans with the extension of a file. */
function namedFiles(section: string): string[] {
  return [
    ...section.matchAll(
      /`([^`\s<>*()]+\.(?:ts|js|cjs|mjs|txt|md|json|yml|svelte))`/g,
    ),
  ].map((match) => match[1]!);
}

describe('the pattern pages (#546)', () => {
  it('are the sixteen numbered pages', () => {
    expect(pages).toHaveLength(16);
  });

  it.each(pages)(
    '%s names the checks that hold it, and each exists',
    (page) => {
      const section = checkedBy(readFileSync(`${FOLDER}/${page}`, 'utf8'));
      expect(section, `${page} has one section „Geprüft durch“`).toBeDefined();
      const files = namedFiles(section!);
      expect(files.length, `${page} names at least one check`).toBeGreaterThan(
        0,
      );
      for (const file of files)
        expect(existsSync(file), `${page}: ${file}`).toBe(true);
    },
  );

  it('name the ratchet of each checked pattern on its page', () => {
    for (const pattern of PATTERNS) {
      const page = pages.find(
        (file) => Number(file.slice(0, 2)) === pattern.number,
      )!;
      const section = checkedBy(readFileSync(`${FOLDER}/${page}`, 'utf8'))!;
      expect(namedFiles(section), page).toContain(pattern.file);
      expect(namedFiles(section), page).toContain('scripts/pattern-checks.ts');
    }
  });
});

describe('reading a page', () => {
  it('finds the section up to the next heading, and none or two as missing', () => {
    expect(
      checkedBy(
        '# T\n\n## Geprüft durch\n\n* `a/b.ts`\n\n## Next\n\n* `c/d.ts`\n',
      ),
    ).toBe('\n\n* `a/b.ts`\n\n');
    expect(checkedBy('# T\n\n* `a/b.ts`\n')).toBeUndefined();
    expect(checkedBy('## Geprüft durch\n\n## Geprüft durch\n')).toBeUndefined();
    expect(checkedBy('### Geprüft durch extra\n')).toBeUndefined();
  });

  it('takes only code spans that look like a path', () => {
    expect(
      namedFiles(
        '* `src/a.test.ts`, `.dependency-cruiser.cjs`, `name-floors.txt`, `settle`, `src/features/<key>/entry.ts`, `*.server.ts`, `a b/c.ts`',
      ),
    ).toEqual(['src/a.test.ts', '.dependency-cruiser.cjs', 'name-floors.txt']);
    expect(namedFiles('`Math.random`, `.prepare(`, `ctx.db`')).toEqual([]);
  });
});
