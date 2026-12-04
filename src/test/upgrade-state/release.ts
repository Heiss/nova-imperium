// The last release as a second copy of the code (#653, layer 2): its tag, read
// from git, unpacked into a folder that runs next to the code under test.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';

/** What the commands of git and tar need; the tests of the helpers pass their own. */
export type Run = (command: string, args: string[], folder: string) => string;

const execute: Run = (command, args, folder) =>
  execFileSync(command, args, {
    ...Object.fromEntries([['cwd', folder]]),
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });

/**
 * The last release: the newest CalVer tag of all refs, sorted as versions
 * (26.9.3 before 26.11.22), the rule of the job "Migrations append-only" in
 * ci.yml. The checkout needs the tags (`fetch-depth: 0`).
 */
export function lastRelease(root: string, command: Run = execute): string {
  const tags = command(
    'git',
    ['tag', '--list', '[0-9]*.[0-9]*.[0-9]*', '--sort=-v:refname'],
    root,
  )
    .split('\n')
    .filter(Boolean);
  const [newest] = tags;
  if (!newest) throw new Error('No release tag in this checkout: fetch tags.');
  return newest;
}

/**
 * The code of a tag in `target`: the files of the tag, the packages of this
 * checkout (the tag must run on the same ones), and the generated files,
 * which no tag holds.
 */
export function unpackRelease(
  root: string,
  release: string,
  target: string,
  command: Run = execute,
): string {
  mkdirSync(target, { recursive: true });
  const archive = path.join(target, '..', `${path.basename(target)}.tar`);
  command('git', ['archive', '--output', archive, release], root);
  command('tar', ['-x', '-f', archive, '-C', target], root);
  const packages = path.join(target, 'node_modules');
  if (!existsSync(packages))
    symlinkSync(path.join(root, 'node_modules'), packages);
  command('node', ['scripts/gen-features.ts'], target);
  return target;
}
