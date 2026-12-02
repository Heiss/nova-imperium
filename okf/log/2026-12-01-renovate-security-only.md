---
type: log-entry
date: 2026-12-01T05:20
kind: Decision
issues: [572, 516, 511, 539, 553, 565, 148, 556, 571]
---

The owner decided that Renovate merges by itself only security updates of severity high or critical, through a workflow that reads the severity of the Dependabot alert, because Renovate cannot filter by severity; every other update goes through the release loop (#572, not built yet). Two patch updates of the documentation site (#516, #511) had moved `main` in the night, and with the up-to-date rule no pull request merged after #539. „Require branches to be up to date before merging“ stays on; the owner switches on the merge queue of #553 right after #565 merges. This replaces the self-merging patch updates of 2026-11-18 and #148. The same morning the owner answered #556 (PR #571): the tie order uses a sequence column of its own, not the rowid; an event due again unchanged is logged, skipped and reported to the admin, the fleet stays; the changelog text stays as proposed.
