---
type: log-entry
date: 2026-12-01T17:00
kind: Code
issues: [590, 578]
---

For #590 (#578), the deletion of an account replaces the player's name in the admin's server messages by „Gelöschter Spieler“ [V]: the name as it was at the deletion, case-sensitive and as a whole word, in the stored reports titled „Servernachricht“ and in their pushes still waiting ([Repositories and the round reset](/architecture/patterns/15-repositories-and-round-reset.md)).
