---
type: log-entry
date: 2026-12-01T07:00
kind: Code
issues: [479, 220]
---

#479 built with the owner's decisions of 2026-11-28 and 2026-11-30: the median of the daily reward of #220 is fixed once a day at 00:05 UTC and holds for the whole day, so two claims of one day give the same reward; the day of the reward (streak, claim, day of the round) changes at 00:05 UTC. The weakest 10 % of the players by total points are left out of the median, rounded half up, as a round setting from 0 to 50 % [V]. The fixed value is stored, so a restart keeps it and a new round starts without one; the state no longer settles every planet of the universe ([Admin](/features/admin.md)).
