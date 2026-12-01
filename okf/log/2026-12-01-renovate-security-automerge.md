---
type: log-entry
date: 2026-12-01T05:45
kind: Decision and code
issues: [572, 553, 565, 516, 511, 148, 573]
---

#572: Renovate merges nothing by itself. [E] (owner, 2026-12-01): a workflow turns on auto-merge (squash) only for Renovate security pull requests whose Dependabot alert is high or critical; everything else is merged by the release loop; „up to date before merging“ stays on, the merge queue of #553 comes after #565. Why: #516 and #511 merged themselves in the night and put every open pull request behind `main`. [V] `renovate.json` without any automerge, security pull requests labelled `security`; `.github/workflows/security-automerge.yml` (`pull_request_target`, the release App from the environment `release`, no code of the pull request) runs `scripts/security-automerge.ts`. [U → R] The Dependabot alerts API asks for `vulnerability_alerts=read`, a permission of a GitHub App, not of the `GITHUB_TOKEN`: the owner grants „Dependabot alerts: Read“ to the release App. Replaces the automerge rules of 2026-11-18 and of #148. See `okf/ops/branching-release.md` and `okf/ops/loop.md`. The owner's answers on PR #573 (2026-12-01): the label is `security`; an unmatched pull request with high or critical alerts also gets the label `frage-owner`.
