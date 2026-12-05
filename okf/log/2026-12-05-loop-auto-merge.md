---
type: log-entry
date: 2026-12-05T22:10
kind: Decision
issues: [712, 787]
---

The release loop follows the owner's decision of 2026-12-05 (#712): the release pull request is merged by auto-merge on a green CI Gate. `.claude/loop.md` ("Never" and the step that tells the owner) and [Release loop](/ops/loop.md) no longer say that the owner merges it by hand; the loop switches auto-merge on, stays on the pull request until it is merged, and switches auto-merge off and on once if the pull request is not queued although the gate is green (#787). Delegated by the coordinator together with `.claude/memory.md`.
