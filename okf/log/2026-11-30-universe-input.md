---
type: log-entry
date: 2026-11-30T23:33
kind: Fix
issues: [536, 524]
---

A cleared field in the admin tab „Universum“ is refused with the text of its range instead of being saved as 0 (#536, owner, 2026-11-30). The check is the one of the automation check (#524), now one shared helper for both, so the two cannot drift apart (see [Admin](/features/admin.md)).
