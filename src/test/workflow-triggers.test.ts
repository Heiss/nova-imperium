// No workflow uses `pull_request_target` (owner, 2026-12-05, #787): in the
// organization such a run does not start at all (startup_failure on every
// pull request), and it would run with the secrets of the base on code that a
// pull request can influence. A job that needs a secret of main runs on a
// schedule from main instead (`security-automerge.yml`).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FOLDER = join(import.meta.dirname, '../../.github/workflows');

describe('the triggers of the workflows (#787)', () => {
  it('name pull_request_target nowhere', () => {
    const found = readdirSync(FOLDER)
      .filter((name) => /\.ya?ml$/.test(name))
      .filter((name) =>
        readFileSync(join(FOLDER, name), 'utf8')
          .split('\n')
          .some((line) => /^\s*pull_request_target\s*:/.test(line)),
      );
    expect(found).toEqual([]);
  });
});
