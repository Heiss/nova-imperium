---
type: log-entry
date: 2026-12-05T11:57
kind: Fix
issues: [572]
---

GitHub restricts `pull_request_target` on public repositories by default
(2026-12-05): every run of „Security auto-merge“ ended in `startup_failure`,
for every pull request. [V] (owner, 2026-12-05) The workflow now runs on a
`schedule` (minutes 7 and 37) and `workflow_dispatch`, on `main`, in the
environment `release` (the App key). `scripts/security-automerge.ts` sweeps
the open pull requests of `renovate[bot]` from this repository with the label
`security` that have no auto-merge yet and runs the unchanged decision for
each; one failure does not stop the others. The auto-merge comes at most 30
minutes after a pull request opens. The Actions policy stays as GitHub set it.
A test (`src/test/security-automerge.test.ts`) forbids `pull_request_target`
in every workflow. Replaces the trigger described in
`okf/ops/branching-release.md` (#572).
