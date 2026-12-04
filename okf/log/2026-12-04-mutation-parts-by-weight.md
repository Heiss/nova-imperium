---
type: log-entry
date: 2026-12-04T23:15
kind: Code
issues: [483, 309, 509, 727]
---

#483, D1 (owner, 2026-11-28; 2026-12-03: weights from the last complete nightly run): the parts of the partial mutation run follow a target weight, not a number of files. `partsOf` weighs the files as the shards are (test time of the mutants in the state of the last complete run) and makes one part for each `PART_WEIGHT` begun, at most one per file and `SHARDS`; a heavy file gets a part of its own, 200 light files are one part. Without that state it stays at 12 files a part (`PART_FILES`), weighed by lines. [V] `PART_WEIGHT` = 20 minutes of mutant time, because a part aims at about 10 minutes (the 11-file part of #309) and Stryker runs 2 mutants at a time (D2). [U] The factor 2 is not measured against a real part: the downloads of the nightly state were not reachable from this session, so the first partial runs after the change show it; the acceptance is no part over 12 minutes, and the constant is the one place to move. Nightly finding: the failed nightly runs of 2026-11-29, 11-30, 12-03 and 12-04 were not flaky; the gate job reported real floor misses on `main` (issues #509, #727: new files below 80 %, `server.ts`, `app.ts`) in files that no pull request had mutated. That is what the partial run cannot see; it is the cause of the red nights, not the parts.
