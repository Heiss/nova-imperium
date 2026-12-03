---
type: log-entry
date: 2026-12-03T15:00
kind: Fix
issues: [670]
---

#670: `weekMs` (`src/server/game/playtime.ts`, the admin sums) copied each player's list for every interval (`[...list, interval]`), so its time grew with the square of the intervals of one player. Measured with 80,000 intervals of one player in the table: 11.2 s before, 63 ms after (`push` into the list). The sum of every player is unchanged: a test compares it with the old computation on 600 intervals of 7 players, and a time budget of 1.5 s on the 80,000 intervals fails with the old code.
