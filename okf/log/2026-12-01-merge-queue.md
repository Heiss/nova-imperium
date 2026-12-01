---
type: log-entry
date: 2026-12-01T02:24
kind: Decision and code
issues: [553, 539, 431, 167, 342]
---

`main` gets a merge queue (owner, #553): every merge forced the other pull requests to take `main` in and run the CI again, and a red `main` (#539) stopped every branch. The CI now also runs on `merge_group`: a group of the queue gets the same change detection as a pull request into `main`, against the base of the group, and its CI Gate is the required check. „Detect changes“ no longer refuses a head that lacks the current `main` (the check of #431 is gone), a group takes over no mutation result (#167), and the push the queue lands takes its proofs (#342) from the run of its group. The queue is on once the owner switches it on in the ruleset of `main` (O33); until then a branch still has to be up to date ([Branching and release](/ops/branching-release.md#merge-queue-of-main-553)).
