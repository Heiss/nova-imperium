---
type: log-entry
date: 2026-12-03T17:00
kind: Fix
issues: [671]
---

#671: the fallback of the placement of a new home planet (`firstSpot` in `src/server/game/planets.ts`) asked the table `position_locks` once for every position that no planet stands on. `placePlanet` now reads the locks that hold now once (`planets.locks`) and tests the positions against that set. Measured on the real table in a universe of 9 × 499 × 20 with the random range full and 3,000 positions locked: 3,001 lock queries before, 1 after; the chosen position is the same (tests against the old choice: planets, active locks, ended locks, a lock that ends exactly now, a full universe). The time did not change in that setup (about 0.1 s before and after, with 10,000 locked positions too): a lookup by primary key is cheap, and reading all planets (`planets.all`) costs as much, so the gain is the number of queries inside the registration transaction, not the time.
