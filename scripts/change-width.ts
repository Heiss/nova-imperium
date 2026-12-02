// The hint on a wide change (#546, owner, 2026-11-30; #542): a feature
// pull request that changes production files in many directories outside
// the feature folders it changes gets a hint, never a failure. A feature
// pull request changes a file in a feature folder (src/features/<key>/ or
// src/features/missions/<key>/); production files are the files of src/
// that are no tests. The hint names the directories when there are more
// than LIMIT of them ([V] 4, the setting of this script).
//
//   git diff --name-only <base> <head> | node scripts/change-width.ts
//        prints the hint as a warning of GitHub Actions and adds it to the
//        summary of the job ($GITHUB_STEP_SUMMARY); always exits 0
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { featureOf } from './core-single-use.ts';

/** More directories than this outside the feature folders give the hint. */
export const LIMIT = 4;

const isProduction = (file: string): boolean =>
  file.startsWith('src/') &&
  !file.startsWith('src/test/') &&
  !/\.test\.ts$/.test(file);

/** The width of a change: the features it changes and the directories outside them. */
export interface Width {
  features: string[];
  outside: string[];
}

/** The features a change touches and the directories of its production files outside them. */
export function widthOf(files: readonly string[]): Width {
  const features = new Set<string>();
  const outside = new Set<string>();
  for (const file of files) {
    const feature = featureOf(file);
    if (feature !== undefined) features.add(feature);
    else if (isProduction(file)) outside.add(path.posix.dirname(file));
  }
  return { features: [...features].sort(), outside: [...outside].sort() };
}

/** The hint for a change, or undefined when it is no wide feature change. */
export function hint(
  files: readonly string[],
  limit = LIMIT,
): string | undefined {
  const { features, outside } = widthOf(files);
  if (!features.length || outside.length <= limit) return undefined;
  return `This feature pull request (${features.join(', ')}) changes production files in ${outside.length} directories outside its feature folders, more than ${limit}: ${outside.join(', ')}. Is it one feature? (#546, a hint, not a gate)`;
}

/** The command: reads the changed files from stdin and prints the hint. */
export function main(input: string, summary: string | undefined): number {
  const files = input.split('\n').filter(Boolean);
  const text = hint(files);
  if (text === undefined) {
    console.log(`No wide feature change (${files.length} files).`);
    return 0;
  }
  console.log(`::warning title=Wide change::${text}`);
  if (summary) appendFileSync(summary, `${text}\n`);
  return 0;
}

if (import.meta.main) {
  try {
    main(readFileSync(0, 'utf8'), process.env.GITHUB_STEP_SUMMARY);
  } catch (error) {
    // A hint never fails the job.
    console.log(`::warning title=Wide change::no hint: ${String(error)}`);
  }
}
