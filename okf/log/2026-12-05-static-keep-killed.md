---
type: log-entry
date: 2026-12-05T12:20
kind: Code
issues: [371, 777, 772]
---

Built the owner's decision of 2026-11-30 on #371 (option 1) and #777: `drop-static` of `scripts/mutation-shards.ts` removes from the incremental file only the results of static mutants that are not „Killed“ (survived, timeout, runtime error) and every „NoCoverage“ result; a killed static result stays. Why: the shards of release 26.12.1 reused 1,813 of 2,433 results but re-tested 620 static mutants, each against the whole suite (shard log of 2026-12-05), and the stale „NoCoverage“ results of `scripts/literal-bounds.ts` (its test joined the mutation run in #772) failed the gate at 75 %. The nightly run and every `--force` run still test every mutant, no floor changed. Risk as for non-static mutants: a stale „Killed“ caused by a change outside the file and its tests stays until the next forced run. Tests in `src/test/mutation-shards.test.ts`. Not measured yet on a real shard; see [Mutation tests and shards](/ops/testing/mutation-tests.md).
