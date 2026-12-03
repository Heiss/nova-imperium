// The base commit of the ratchets. This module was the size ratchet of
// src/client/main.ts (#242, owner, 2026-11-16; #317 part 4): the file must not
// have more lines than on the base. The owner dropped that check on
// 2026-12-02 (#546); what the other ratchets share stays: the commit a change
// is measured against, a git command, and the command line of a check.
//
// The base is the commit the change is measured against:
//   <ratchet> <base>   the commit or branch <base>; the CI passes the base of
//        the pull request (the first parent of the merge commit it tests) or,
//        for a push, the commit before it
//   <ratchet>          the merge base with origin/main (locally); skipped when
//        origin/main is not fetched
import { spawnSync } from 'node:child_process';

/** The branch a local check compares with. */
export const MAIN = 'origin/main';

/** A git command in root: its exit status and its output. */
export function git(
  root: string,
  args: string[],
): { status: number; out: string } {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { status: result.status ?? 1, out: result.stdout };
}

/** The commit the check measures against, or undefined when there is none. */
export function baseOf(
  root: string,
  arg: string | undefined,
  ci: boolean,
): string | undefined {
  if (arg !== undefined) {
    // The all-zero commit of a push that creates a branch: nothing before it.
    if (/^0+$/.test(arg)) return undefined;
    if (
      git(root, ['rev-parse', '--verify', '--quiet', `${arg}^{commit}`]).status
    )
      throw new Error(`The base ${arg} is missing; fetch it before the check.`);
    return arg;
  }
  if (ci) throw new Error('The CI passes the base commit.');
  const found = git(root, ['merge-base', 'HEAD', MAIN]);
  return found.status === 0 ? found.out.trim() : undefined;
}

/** The command of a ratchet: its check of the working directory, printed. */
export function ratchetMain(
  check: (
    root: string,
    ci: boolean,
    arg?: string,
  ) => { code: number; text: string },
): number {
  const { code, text } = check(
    process.cwd(),
    process.env.CI === 'true',
    process.argv[2],
  );
  (code ? console.error : console.log)(text);
  return code;
}
