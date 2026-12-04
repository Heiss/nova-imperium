import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';
import base from './vitest.base.ts';

// The configuration Stryker runs the tests with (stryker.config.json,
// `vitest.configFile`): the normal one, without the tests that compare the
// real source tree. Stryker instruments the files it mutates, so such a test
// reads the instrumented copy in its sandbox and fails in the initial dry run
// (nightly run 47005464888). The list is `stryker.excluded` in ci-scope.json;
// the normal suite (`pnpm test`, the CI) runs every one of them. It runs as one
// project: the two projects of #483 are for the normal suite only.
const { stryker } = JSON.parse(readFileSync('ci-scope.json', 'utf8')) as {
  stryker: { excluded: string[] };
};

export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: ['src/**/*.test.ts'],
      exclude: [...configDefaults.exclude, ...stryker.excluded],
    },
  }),
);
