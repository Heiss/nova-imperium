import { readFileSync } from 'node:fs';

/**
 * The test files that run in a worker of their own (#483, D5): the lines of
 * vitest-isolated.txt, paths or patterns, without the comments.
 */
export const ISOLATED: string[] = readFileSync(
  new URL('./vitest-isolated.txt', import.meta.url),
  'utf8',
)
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'));
