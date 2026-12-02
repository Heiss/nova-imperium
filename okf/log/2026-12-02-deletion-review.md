---
type: log-entry
date: 2026-12-02T11:50
kind: Fix
issues: [590, 578, 618]
---

Review of #590 (#578): the deleted name in the admin's server messages is now matched by the rule of the names (`nameKey`, #618) instead of case-sensitively [V], in the stored reports and in the pushes still waiting (every server message is read, the match is by folded clusters of letters, `src/server/announcements.ts`); the existing tests that expected „anna“ to stay now expect it to go. The refusal „Der eingegebene Name stimmt nicht mit dem Spieler überein.“ of the admin deletion is marked [V] in the code and in `okf/features/admin.md`.

The backfill of the report participants (migration `20261201T0800-report-participants`, not yet on main, so extended in place) now also covers the reports stored before #578 that the first version missed: the invitation to a union attack, the three hold reports (sent, arrived, sent away), and the battle and spy reports that show other players apart (`held`, `attackers`). They were found by a generic check: the guard of the tests (`src/server/test-helpers.ts`) now runs every report a test writes through the backfill (inside a savepoint that is rolled back) and fails when a player the report names would not be among the participants; with it the whole suite listed the kinds the backfill missed (98 failing tests before the extension). The upgrade test holds one stored report of each kind; `src/server/report-backfill-guard.test.ts` pins the guard itself.
