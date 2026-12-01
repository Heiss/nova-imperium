---
type: log-entry
date: 2026-12-01T03:40
kind: Code
issues: [546, 575, 544]
---

The older patterns are checked in the CI as ratchets (#546): German strings outside the text files, Svelte files included (pattern 2, 992 today), writes to a stock outside `economy` and `settle` (3, 14; the booking of every change of a stock is #575), branches on the mission outside the mission folders (4, 5), `Math.random` in the core and the features (5, 2), place ids built or read by hand (6, none), `ctx.db` and `.prepare(` outside the repositories and the migrations (8, 166). Every pattern page now names its checks under „Checked by“, and a meta-test checks that the named files exist; pattern 7 waits for the guard of #544 ([Code checks as ratchets](/ops/code-checks.md)).
