---
type: log-entry
date: 2026-12-03T20:00
kind: Code
issues: [697, 593, 595, 585]
---

#697, fourth round of „Geklärt“ (owner, 2026-12-03, posted by the relay, confirmed by the coordinator): an issue with the label `follow-up` goes on the last stage of `pnpm loop:queue` without a „Geklärt“ comment (`prio:hoch` wins over it, and it is not asked to clarify), and an `in progress` label of three days or more without a branch `claude/…-<n>` and without a pull request that names the issue is listed as stale and not counted as a builder (the time is that of the last „labeled“ event, the branches come from `git/matching-refs`). Stage 1 without „Geklärt“, the closing of #593, #595 and #585 and the stale labels were done before; „a small bug before a feature“ stays dropped ([Release loop](/ops/loop.md)).
