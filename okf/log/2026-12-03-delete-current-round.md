---
type: log-entry
date: 2026-12-03T08:00
kind: Fix
issues: [669]
---

„Runde löschen“ no longer deletes the round the game is still in (#669). After „Runde abschließen“ the closed round stays the running one until „Neue Runde“, and a deleted row was created again as an active, partial round by the next event. The refusal is a proposed sentence ([Round archive](/features/round-archive.md)).
