---
type: log-entry
date: 2026-12-02T20:48
kind: Fix
issues: [574, 560]
---

The account watch of #574 had 28 type escapes the ratchet of #560 does not allow (`as`, `!`): `address-salt.ts`, the repository `db/repos/account-watch.ts`, `game/account-watch.ts`, `game/shared-connections.ts` and `http/account-watch.ts`. They are typed away, behaviour unchanged: the rows of the queries are read by their shape (new `src/server/db/typed-rows.ts`: text, number, NULL, one of a few words; `readRows`, `readRow`, `readOne`, `parsePlain`), a stored contact has its row and an agreed connection its time as types, a warning code is checked, `byPair` gives the pairs as a list, and the window of the proxy warning is read with a loop instead of `!`. A row that has not the shape of its query now throws instead of giving a wrong value later. New tests: the link errors of the salt (EEXIST passes, any other stops, the very error is thrown), a case reported again, the members and targets of the audit line of a deleted account, the first and last of two merged cases, `byPair` for ids that run together. Stryker on the changed files 97.6 %.
