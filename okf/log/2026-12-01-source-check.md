---
type: log-entry
date: 2026-12-01T02:08
kind: Code
issues: [554, 505, 512]
---

A CI check against invented decisions (#554, owner, 2026-12-01): every new or changed [E] in the OKF bundle names its source, an issue or the owner with a date, and every pull request links an issue with a „Geklärt“ comment, except Renovate, the release and the label „kein-issue“. It follows two pull requests that recorded rules as the owner's decisions without either (#505, #512). See [Branching and release](/ops/branching-release.md). The owner's answers (2026-12-01): no run on an edit of the description, no exception for a hotfix merge-back, owner with a date counts, the exceptions stay, and the script is mutated with a floor of 80 % and tests of its command line.
