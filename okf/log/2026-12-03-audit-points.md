---
type: log-entry
date: 2026-12-03T15:09
kind: Decision
issues: [480, 700, 684, 482, 483, 484, 657, 663, 710]
---

The owner decided the open points of the audit issues (#480, #700, #684, #482, #483, #484) and of #657 and #663: a read stays free of writes except the daily streak and the highest level, both persisted; the keys of repeated actions survive a restart; the CI budget of 6 minutes and the app.js budget are not raised; the image is measured by what an update pulls. Stage 1 of the loop queue comes first even at the limit of own pull requests (#710) ([Performance audit](/architecture/performance-audit.md)).
