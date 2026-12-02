---
type: log-entry
date: 2026-12-02T21:01
kind: Fix
issues: [546, 541, 578, 590]
---

The deletion of an account complies with the ratchets of pattern 2 and 8 of #546 (the coordinator, 2026-12-02: new code complies, only the owner raises a ratchet). The German texts of the deletion (the admin's refusals and note, the mail to the player, the two entries of the form) are in `src/core/account-deletion-texts.ts`, wording unchanged; the name of a deleted player in server messages is `DELETED_PLAYER` of `round-report.ts`. The SQL moved into repositories: `accountDeletions` (the runner of the declarations), `announcements` (the server messages and their waiting pushes, rewritten by `announcements.ts`), `mailQueue` (the queue of #570, with its round reset and its deletion declaration) and `admin.forgetDeletedNames()`. The ratchet files only went down (`delete-account.ts` 12 database accesses to 0, 3 texts to 1). What stays: the literal titles and texts of the frozen migration `20261201T0800-report-participants` (10 German strings, pattern 2), for the owner to exempt or raise. The rule for the guard of the tests that asks the backfill about every report is on the page of the pattern (`NEW_REPORT_KINDS`).
