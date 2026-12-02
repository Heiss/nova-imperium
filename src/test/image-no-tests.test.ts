// The runtime image holds no test (#594, #560): a dependency that ships its
// own tests with its sources (zod keeps them under src/) must not bring them
// into the layer of `node_modules`. The CI job of the image lists the files of
// the image and fails on a test; this pins the prune that keeps it green and
// the check itself.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DOCKERFILE = readFileSync('Dockerfile', 'utf8');
const CI = readFileSync('.github/workflows/ci.yml', 'utf8');

const stage = (name: string): string => {
  const start = DOCKERFILE.indexOf(`AS ${name}\n`);
  expect(start, `stage ${name}`).toBeGreaterThan(-1);
  const next = DOCKERFILE.slice(start + 1).search(/\nFROM /);
  return next < 0
    ? DOCKERFILE.slice(start)
    : DOCKERFILE.slice(start, start + 1 + next);
};

describe('no test in the image', () => {
  it('deletes the tests of the dependencies in the stage that makes node_modules', () => {
    const prod = stage('prod-deps');
    expect(prod).toContain(
      "find node_modules/.pnpm -type f \\( -name '*.test.*' -o -name '*.spec.*' \\) -delete",
    );
    // After the install and the prune of better-sqlite3, before the layer is copied.
    expect(prod.indexOf('pnpm install')).toBeLessThan(
      prod.indexOf("-name '*.test.*'"),
    );
    expect(prod.indexOf('prebuilds/linux-x64.node')).toBeLessThan(
      prod.indexOf("-name '*.test.*'"),
    );
  });

  it('keeps the check of the image as strict as it was', () => {
    expect(CI).toContain(
      '(^|/)(sh|bash|dash|busybox|npm|npx|pnpm|corepack|gcc|cc|apt|apt-get|dpkg)$|\\.test\\.ts$',
    );
  });
});
