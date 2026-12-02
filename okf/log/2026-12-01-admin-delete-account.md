---
type: log-entry
date: 2026-12-01T03:30
kind: Code
issues: [541, 191, 570]
---

#541: the admin deletes a player's account. [E] (owner, 2026-11-30): the same consequences as the own deletion of #191, a required reason, the player's name typed as the confirmation, an audit entry and a mail to the player. [V] `POST /api/admin/delete-account` runs the code of the own deletion (a test compares every table after both), refuses the admin's own and another admin's account, writes the entry `deleteAccount` with the reason (as a moderation) and mails after the commit; the form „Konto löschen“ stands in the player record. See `okf/features/admin.md`. The owner's answers on PR #570 (2026-12-01): the audit entry also holds the name, which a new round removes; a mail that fails is queued and retried (`mail_queue`, hourly, a week); the form is the fourth choice „Konto löschen“ of „Eingriff“.
