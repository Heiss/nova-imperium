---
type: log-entry
date: 2026-12-03T13:00
kind: Fix
issues: [557, 652]
---

Nightly mutation run 47005464888 (main 725c84fe) failed in Stryker's initial dry run in shards 6 and 11, not at a floor: `action-keys.answers.test.ts` (#557) found 10 instead of 9 actions and the ratchets of pattern 2 (#652) differed, because both read the source tree and Stryker's sandbox holds instrumented copies. The tests that compare the real tree are now left out of Stryker's runs by its own Vitest configuration (`vitest.stryker.config.ts`), listed in the table `stryker` of `ci-scope.json`; the normal suite and the CI still run them. `pattern-checks.test.ts` keeps its fixture tests, the real-tree part is `pattern-ratchets.test.ts`. `src/test/stryker-tests.test.ts` makes a new test that reads the tree choose a list. [Mutation tests and shards](/ops/testing/mutation-tests.md).
