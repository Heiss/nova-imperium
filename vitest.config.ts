import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.base.ts';
import { ISOLATED } from './vitest.isolated.ts';

// Two projects (#483, D5; owner, 2026-12-03): the files of vitest-isolated.txt
// run each in a worker of its own with fresh modules, as every file did; all
// the others share the worker and the modules of the one before them, which
// saves loading the same modules again for each of the 600 files. The guard
// src/test/vitest-isolation.test.ts keeps a file that replaces a module out of
// the shared project, and the nightly run in a random order finds a file that
// depends on the one before it (.github/workflows/unit-nightly.yml).
export default mergeConfig(
  base,
  defineConfig({
    test: {
      // Tests of scripts start git and shell processes; under the load of the
      // coverage run in the CI some took 9 s (#483), the default is 5 s. A hung
      // test still fails, after 30 s.
      testTimeout: 30_000,
      projects: [
        {
          extends: true,
          test: { name: 'isolated', include: ISOLATED },
        },
        {
          extends: true,
          test: {
            name: 'shared',
            isolate: false,
            include: ['src/**/*.test.ts'],
            exclude: [...configDefaults.exclude, ...ISOLATED],
          },
        },
      ],
    },
  }),
);
