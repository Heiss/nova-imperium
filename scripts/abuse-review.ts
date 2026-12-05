// The ratchet of the feature pages without an abuse review (owner,
// 2026-12-05, okf/ops/abuse-review.md): every page in okf/features/ has the
// section `## Abuse potential` with a text (what was checked, alone and in
// combination with other features, and which rules close the gaps, or
// „None: <reason>"). The pages from before the rule stand in
// ratchets/abuse-review.txt, a list that may only shrink
// (scripts/ratchet.ts); a new page without the section is a finding that
// fails the check.
//
//   node scripts/abuse-review.ts [<base>]   checks against the base (the CI
//        passes HEAD^1; locally the merge base with origin/main)
//   node scripts/abuse-review.ts --write    lowers ratchets/abuse-review.txt
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type Counts, type Ratchet, ratchetCli } from './ratchet.ts';

/** The ratchet file. */
export const FILE = 'ratchets/abuse-review.txt';

/** The folder of the feature pages. */
export const FOLDER = 'okf/features';

/** The heading of the section. */
export const HEADING = 'Abuse potential';

/** Whether <page> has the section with at least one line of text. */
export function hasReview(page: string): boolean {
  const lines = page.split('\n');
  const start = lines.findIndex((line) =>
    new RegExp(`^#{2,3} ${HEADING}\\s*$`).test(line),
  );
  if (start < 0) return false;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6} /.test(line)) return false;
    if (line.trim()) return true;
  }
  return false;
}

/** The feature pages of the checkout at <root> without the section. */
export function pagesWithout(root: string): Counts {
  const missing = new Map<string, number>();
  for (const name of readdirSync(path.join(root, FOLDER)).sort()) {
    if (!name.endsWith('.md')) continue;
    const file = `${FOLDER}/${name}`;
    if (!hasReview(readFileSync(path.join(root, file), 'utf8')))
      missing.set(file, 1);
  }
  return missing;
}

/** The ratchet of the feature pages without an abuse review. */
export const ABUSE: Ratchet = {
  file: FILE,
  what: 'feature pages without an abuse review',
  header: [
    'The pages of okf/features/ without the section "Abuse potential" (okf/ops/abuse-review.md): the ones from before the rule, to be audited.',
    'The list may only shrink; only the owner adds a line. Lower it with: node scripts/abuse-review.ts --write',
  ],
  bare: true,
  find: pagesWithout,
};

if (import.meta.main) await ratchetCli(ABUSE);
