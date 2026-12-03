// The base commit of the ratchets (scripts/size-ratchet.ts, since the owner
// dropped the size ratchet of src/client/main.ts on 2026-12-02, #546): the
// commit a change is measured against, a git command, and the command line.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  baseOf,
  git as runGit,
  MAIN,
  ratchetMain,
} from '../../scripts/size-ratchet.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A git repository; git runs a git command in it. */
const repo = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'size-ratchet-'));
  made.push(dir);
  const git = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_AUTHOR_NAME: 'x',
        GIT_AUTHOR_EMAIL: 'x@example.org',
        GIT_COMMITTER_NAME: 'x',
        GIT_COMMITTER_EMAIL: 'x@example.org',
      },
    }).trim();
  git('init', '-q', '-b', 'main');
  /** Writes a new file and commits it; the commit. */
  let count = 0;
  const commit = (): string => {
    writeFileSync(path.join(dir, `file${++count}.txt`), 'x\n');
    git('add', '-A');
    git('commit', '-qm', 'c', '--allow-empty');
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, commit };
};

afterEach(() => vi.restoreAllMocks());

describe('the base of a ratchet', () => {
  it('is the commit named, when git finds it', () => {
    const { dir, commit } = repo();
    const first = commit();
    commit();
    expect(baseOf(dir, first, true)).toBe(first);
    expect(baseOf(dir, 'HEAD~1', false)).toBe('HEAD~1');
  });

  it('is none for the all-zero commit of a push that creates a branch', () => {
    const { dir, commit } = repo();
    commit();
    expect(baseOf(dir, '0'.repeat(40), true)).toBeUndefined();
    expect(baseOf(dir, '0', false)).toBeUndefined();
  });

  it('knows a base only when git finds its commit', () => {
    const { dir, commit } = repo();
    commit();
    expect(() => baseOf(dir, 'f'.repeat(40), true)).toThrow(
      `The base ${'f'.repeat(40)} is missing; fetch it before the check.`,
    );
    // Names that look like the all-zero commit of a new branch, but are not.
    for (const name of ['10', '01', 'a0', '0a', '00x0'])
      expect(() => baseOf(dir, name, false)).toThrow(
        `The base ${name} is missing; fetch it before the check.`,
      );
    // git cannot even start in a folder that is not there.
    expect(() => baseOf(path.join(dir, 'nowhere'), 'HEAD', false)).toThrow(
      'The base HEAD is missing',
    );
  });

  it('is the merge base with origin/main without an argument, none while it is not fetched', () => {
    const { dir, git, commit } = repo();
    commit();
    expect(baseOf(dir, undefined, false)).toBeUndefined();
    const fork = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    commit();
    expect(baseOf(dir, undefined, false)).toBe(fork);
    // Main moved on after the fork: the base stays the fork point.
    git('checkout', '-q', '-b', 'topic');
    git('checkout', '-q', 'main');
    commit();
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', 'topic');
    expect(baseOf(dir, undefined, false)).toBe(git('rev-parse', 'topic'));
    expect(MAIN).toBe('origin/main');
  });

  it('is asked of the CI: it has to pass the base', () => {
    const { dir, commit } = repo();
    commit();
    expect(() => baseOf(dir, undefined, true)).toThrow(
      'The CI passes the base commit.',
    );
  });
});

describe('the git command', () => {
  it('gives the exit status and the output of the command in the folder', () => {
    const { dir, commit } = repo();
    const first = commit();
    expect(runGit(dir, ['rev-parse', 'HEAD'])).toEqual({
      status: 0,
      out: `${first}\n`,
    });
    expect(
      runGit(dir, ['rev-parse', '--verify', '--quiet', 'nothing']).status,
    ).toBe(1);
    expect(runGit(path.join(dir, 'nowhere'), ['status']).status).not.toBe(0);
  });
});

describe('the command of a ratchet', () => {
  it('hands the folder, the CI flag and the first argument to the check and prints the text', () => {
    const calls: unknown[][] = [];
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const argv = process.argv;
    const ci = process.env.CI;
    try {
      process.argv = ['node', 'script', 'base'];
      process.env.CI = 'true';
      expect(
        ratchetMain((...args) => {
          calls.push(args);
          return { code: 0, text: 'fine' };
        }),
      ).toBe(0);
      process.env.CI = 'false';
      process.argv = ['node', 'script'];
      expect(
        ratchetMain((...args) => {
          calls.push(args);
          return { code: 1, text: 'broken' };
        }),
      ).toBe(1);
    } finally {
      process.argv = argv;
      if (ci === undefined) delete process.env.CI;
      else process.env.CI = ci;
    }
    expect(calls).toEqual([
      [process.cwd(), true, 'base'],
      [process.cwd(), false, undefined],
    ]);
    expect(log.mock.calls).toEqual([['fine']]);
    expect(error.mock.calls).toEqual([['broken']]);
  });
});
