---
type: log-entry
date: 2026-12-02T05:00
kind: Fix
issues: [643]
---

The E2E seed `moveHome` (`e2e/seed/relocate.ts`, called by `register()` of the helpers) moved the home planet by writing a new row under the new id and deleting the old one, and the new row had no `active_at`: the activity the registration login had recorded was gone, so `activity.spec.ts` (#643) showed „(Aktiv)“ only when the activity ping of the logout click reached the server before the logout request, which it did not in about one run of 40. The seed now carries `active_at` to the new row; `src/test/seed-relocate.test.ts` runs the seed part on a database and pins the move, the activity, that a planet without activity gets none, and every column of the row (a new column of `planets` fails it until the move keeps it too). The other seed parts do not replace a row under a new id (`home` changes the fields of the same planet, a colony and a moon are new rows or an update on the same id, which keeps the column).
