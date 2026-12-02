---
type: log-entry
date: 2026-12-02T16:00
kind: Fix
issues: [573, 572]
---

#573 (review): `scripts/security-automerge.ts` took the packages from every table row of the description, release notes of the upstream projects included, so a row of a foreign package there could turn on auto-merge for a pull request that does not fix its alert. [V] Now only the table above the first line of dashes or `<details>` counts, and each package must appear with its new version in an added line of a `package.json` or `pnpm-lock.yaml` of the pull request (pulls files API, read only); a patch GitHub leaves out counts as no evidence. See `okf/ops/branching-release.md`.
