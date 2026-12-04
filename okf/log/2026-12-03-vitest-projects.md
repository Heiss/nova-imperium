---
type: log-entry
date: 2026-12-03T17:40
kind: Code
issues: [483]
---

#483, D5 (owner, 2026-12-03): the unit tests run in two Vitest projects. The files of `vitest-isolated.txt` (the files that replace a module with `vi.mock`, `vi.doMock` or `vi.hoisted`, and the files that keep state a later file would see) run each in a worker of their own with fresh modules, as every file did; all other files share their worker and its modules (`isolate: false`). `src/test/vitest-isolation.test.ts` finds every file that replaces a module in the syntax tree and fails for one that is not on the list, for a line that names no file, and for a file that would run in none or in both projects. `unit-nightly.yml` runs the shared project at night with the files in a random order and prints the seed; a file that fails there moves to the list. The shared options are in `vitest.base.ts`, the two projects in `vitest.config.ts`; Stryker keeps running one project (`vitest.stryker.config.ts`). The shared unit tests count as a night workflow: `unit-nightly.yml` is in the lists of `scripts/night-proof.ts` and `scripts/loop-github.ts`. Four tests more (the guard).
 The two tests that read the Vitest configuration now read the projects.

First nightly-style run after the merge of main (2026-12-04): the guard put `src/client/lazy.test.ts` and `src/client/passkeys.test.ts` (both replace modules) on the list. `src/client/features/galaxy-protection.test.ts` set `document` for the whole worker with a module-level `vi.stubGlobal` and never took it away; the next file in the worker (`maintenance.test.ts`, which loads `network.ts` that reads `document.documentElement`) failed in a shuffled order, so the file now ends with `vi.unstubAllGlobals()`. Knip's Vitest plugin took the default include of the isolated project for `website/test/*.mjs`; `knip.json` limits the Vitest entries to `src/**/*.test.ts`.
