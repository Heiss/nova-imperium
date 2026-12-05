---
type: log-entry
date: 2026-12-05T20:00
kind: Code
issues: [653]
---

#653, layer 2: the folder `src/test/upgrade-state/allowed/` is emptied at each release (owner, 2026-12-03), but the release 26.12.1 left its 15 entries, so every branch that contained the release failed the compare "listed, but no difference" in the job „Migrations append-only“. The folder is emptied now (a `.gitkeep` keeps it in git), and the test that the entries have reasons and sources no longer demands one entry at least, because an empty folder is the state right after a release. The compare itself is unchanged: an entry that matches nothing and a difference without an entry still fail it.
