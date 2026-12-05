---
type: log-entry
date: 2026-12-05T22:20
kind: Decision
issues: [787, 572]
---

The Security auto-merge no longer runs on `pull_request_target`, which fails with startup_failure in the organization. `security-automerge.yml` runs every 30 minutes from main (and on demand) and sweeps the open Renovate pull requests with the security label that have no auto-merge yet. The same job watches the release pull request: when the CI Gate is green for more than 10 minutes and no merge group run names it, auto-merge is switched off and on once (#787). A test in the gate (`workflow-triggers.test.ts`) bans `pull_request_target` in every workflow. Wish of the owner, 2026-12-05.
