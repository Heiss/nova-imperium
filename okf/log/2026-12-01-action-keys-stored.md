---
type: log-entry
date: 2026-12-01T00:50
kind: Code
issues: [551, 450, 547, 557]
---

#551 built with the owner's decision of 2026-12-01: the outcomes of the action keys of #450 are stored in the table `action_keys`, so a restart between an action and its repetition does not run it twice; part of the safety net of #547. Kept 10 minutes and purged by the hourly sweep, the memory a cache in front of it [V]. The row of a game action is written inside the transaction of the action (owner, #551 Geklärt), so the action and its key commit together; refusals and admin writes are written right after the run [V]. Only thin outcomes are stored (review of #557): `ok`, `msg` and a refusal of the game; no invitation link, no page of messages or report, no refusal of the limit of actions, at most 2,000 characters and the newest keys of a player, a failed write of a sealed row rolls the action back, other failed writes are logged. No change a player sees.
