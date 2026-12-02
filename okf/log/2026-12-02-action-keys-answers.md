---
type: log-entry
date: 2026-12-02T13:00
kind: Decision and code
issues: [551, 557, 501, 524]
---

#551, review of #557: two answers the table of action keys did not keep, so a repeat after a restart ran the action again. The scan of the Auspex-Phalanx pays and answers `data`, and the admin switch „Automatisierung prüfen“ answers `botCheck`. [V] Now `botCheck` is a kept field, and an action that changes the game and answers `data` (`KEEPS_DATA`: `scan`) keeps it within 2,000 characters, else the answer without it, so a repeat never pays or switches twice. The other actions that answer `data` only read, and what they read is never stored. `action-keys.answers.test.ts` reads the source: every action that answers `data` and every answer of an admin write must take a side, so a new one fails first. The migration is `20261202T1200-action-keys`: it sorts after the last migration of `main`. The brake still skips the admin actions (#501, #524).
