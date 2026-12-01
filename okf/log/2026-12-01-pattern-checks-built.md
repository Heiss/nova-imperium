---
type: log-entry
date: 2026-12-01T03:40
kind: Code
issues: [546, 544]
---

The older patterns are checked in the CI as ratchets (#546): German strings outside the text files (pattern 2, 819 today), writes to a stock outside `settle` (3, 19), branches on the mission outside the mission folders (4, 5), `Math.random` in the core and the features (5, 2), place ids built or read by hand (6, none), `ctx.db` and `.prepare(` outside `src/server/db` (8, 159). Every pattern page now names its checks under „Geprüft durch“, and a meta-test checks that the named files exist; pattern 7 waits for the guard of #544 ([Code checks as ratchets](/ops/code-checks.md)).
