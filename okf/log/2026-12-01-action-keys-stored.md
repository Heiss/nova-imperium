---
type: log-entry
date: 2026-12-01T00:50
kind: Code
issues: [551, 450, 547]
---

#551 built with the owner's decision of 2026-12-01: the outcomes of the action keys of #450 are stored in the table `action_keys`, so a restart between an action and its repetition does not run it twice; part of the safety net of #547. Kept 10 minutes and purged by the hourly sweep, the memory a cache in front of it [V]. The row is written right after the run, not inside the transaction of the action [V], because that transaction also carries what a refusal writes. No change a player sees.
