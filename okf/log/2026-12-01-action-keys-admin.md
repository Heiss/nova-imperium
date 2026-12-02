---
type: log-entry
date: 2026-12-01T17:30
kind: Code
issues: [551, 557]
---

The owner's answer on Q3 of the stored action keys (#551, pull request #557): the admin writes take the seal too. Revoke, announce, moderate, moon, bot-check and totp-reset seal their answer inside the transaction of their audit entry, so a repeated request never runs an admin write twice, also over a restart; the answer of a server message (how many it reached) is stored so that a repeat sends nothing ([Server actions](/architecture/patterns/07-server-actions.md)).
