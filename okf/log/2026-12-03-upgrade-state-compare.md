---
type: log-entry
date: 2026-12-03T18:10
kind: Code
issues: [653]
---

#653, layer 2, the parts that do not depend on where the allowed differences are written (the owner's question Q35 is open): `src/test/upgrade-state/` unpacks the last release (the newest CalVer tag of all refs, the rule of the job "Migrations append-only", from `git archive` into a folder with the packages of the checkout and its generated files), loads its server code next to the code under test, registers five players with the code of the release and changes them with the parts of its `e2e/seed/` (the frame `e2e/seed.ts` needs the ledger of the E2E helpers and is not used), reads every player's state at a fixed time (`Date` is fixed, `createCtx` gets the clock, chance and ids), lets the code under test migrate a copy of the database and reads the states again. `diff.ts` lists every leaf that differs by path (`added`, `removed`, `changed`) and judges the list against an allowed list given as input: a difference no entry allows and an entry that matches no difference both fail. The allowed list `allowed.ts` is empty, so `upgrade-state.test.ts`, which runs only with `NOVA_UPGRADE_STATE` set, finds 73 differences from 26.11.32 and fails; the unit tests of the diff and the release helpers run in the normal suite. The test needs the tags: the job `check` checks out with `fetch-depth: 2` and has none, the jobs `migrations`, `compose`, `static` and `sources` use `fetch-depth: 0`. The run takes about 5 s here. No step is added to the CI yet.
