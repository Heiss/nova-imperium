---
type: log-entry
date: 2026-12-03T16:00
kind: Code
issues: [684, 578]
---

#684 (owner, 2026-12-03): the test helper that checks every report a test writes against the backfill of #578 runs the migration on a small in-memory database of its own, not on the database of the test. The small database holds the report, its recipient, the players whose name stands in the report and the places whose coordinates stand in its title; the migration's `UPDATE` over the whole table of reports, once for every report written, was the quadratic cost behind the arrivals test (`journal-cost.test.ts`, "measures 1000 arrivals", 17.8 s under coverage → 5.3 s, 16.6 s without → 5.0 s; the file 22 s → 9.7 s under coverage). `report-backfill-small.test.ts` gives 17 reports, one of every kind the migration knows and the ones it leaves alone, to the helper and, on a database of the version before it, to the real migration, and compares the participants; the same test fails when the helper leaves out the places, the players or the migration. No limit of a test is raised.
