// The ratchet of the feature pages without an abuse review (owner,
// 2026-12-05): which pages count as reviewed, and that the checked-in list is
// exact.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ABUSE,
  FOLDER,
  hasReview,
  pagesWithout,
} from '../../scripts/abuse-review.ts';

describe('what counts as an abuse review', () => {
  it('needs the heading and a line of text below it', () => {
    expect(
      hasReview('# T\n\n## Abuse potential\n\nNone: no resources.\n'),
    ).toBe(true);
    expect(
      hasReview('# T\n\n### Abuse potential\nHiding fleets: closed.'),
    ).toBe(true);
  });
  it('rejects a missing, empty or misspelled section', () => {
    expect(hasReview('# T\n\ntext\n')).toBe(false);
    expect(hasReview('# T\n\n## Abuse potential\n')).toBe(false);
    expect(hasReview('# T\n\n## Abuse potential\n\n## Next\ntext\n')).toBe(
      false,
    );
    expect(hasReview('# T\n\n## Abuse potentials\ntext\n')).toBe(false);
    expect(hasReview('# T\n\nAbuse potential\ntext\n')).toBe(false);
  });
});

describe('the pages without a review', () => {
  it('lists the pages that lack it, and only .md files', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'abuse-'));
    mkdirSync(path.join(root, FOLDER), { recursive: true });
    const write = (name: string, text: string): void =>
      writeFileSync(path.join(root, FOLDER, name), text);
    write('a.md', '# A\n\n## Abuse potential\n\nNone: nothing.\n');
    write('b.md', '# B\n');
    write('notes.txt', 'x');
    expect([...pagesWithout(root).keys()]).toEqual([`${FOLDER}/b.md`]);
  });
  it('matches ratchets/abuse-review.txt exactly', async () => {
    const found = [...(await ABUSE.find(process.cwd())).keys()].sort();
    const listed = readFileSync(ABUSE.file, 'utf8')
      .split('\n')
      .filter((line) => line && !line.startsWith('#'))
      .sort();
    expect(listed).toEqual(found);
  });
});
