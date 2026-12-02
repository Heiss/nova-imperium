---
type: log-entry
date: 2026-12-01T23:58
kind: Decision
issues: [594, 484, 622, 606]
---

The owner decided that the release loop looks, before it starts an issue, for other ready issues on the same files or area and builds them in one pull request when that is cheaper, for example the scratch image (#594) with #484 and the image pinning of #622. A migration stays alone (#606), and issues waiting for the owner or parts that make a pull request hard to review are not bundled ([Release loop](/ops/loop.md)).
