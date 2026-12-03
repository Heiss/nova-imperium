---
type: log-entry
date: 2026-12-03T20:00
kind: Code
issues: [700, 703, 704, 699]
---

#700, first part: the repositories except `planets`, `players` and `admin` (open in #703 and #704) write their statements into a class of their own, `Statements`, in the file of the repository: one member per statement, each prepared the first time it is used and kept for the life of the repository (`once` in `rows.ts`), not through the text-keyed view of #699 at each call site. A statement is not prepared when the repository is made, as the issue says: a repository also reads a database of an older schema (the upgrade tests of migrations 9 to 19 and the later ones read their data through the repositories before the tables of later migrations exist), and preparing all statements at once fails there. A test makes all repositories on an empty database and counts no `prepare`. Dynamic SQL (`DELETE FROM ${table}`, the `IN (…)` list of `rounds.ts`, the union purge, the `CHAT` fragments of `guilds.ts`, the due query of `fleets.ts`, the `UPDATE … SET ${field}` of `account-watch.ts`) stays at its call site and is still kept by the text-keyed view, so the view is not removed yet. The statements run and the prepares of a state build are unchanged (1,095 / 1,913 / 2,205 and 7); the time of `stateFor` is the same within the noise (7–14 ms, shown system).
