---
type: log-entry
date: 2026-12-01T01:50
kind: Fix
issues: [558, 93]
---

#558 fixed with the owner's decision of 2026-12-01: the field „Haltezeit“ of an expedition names „höchstens N Stunden“ (N the hours the player enters, before the universe speed), and the fleet form checks the stay with the same `stayError` as the server before it sends, showing the same message („Die Haltezeit beträgt höchstens N Stunden.“, now `stayRefusal` of `src/core/fleet-checks.ts`, which the server sends too). Nothing is sent above N. The limit itself (#93) was right.
