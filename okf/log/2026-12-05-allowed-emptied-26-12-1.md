---
type: log-entry
date: 2026-12-05T19:50
kind: Code
issues: [653]
---

The tag 26.12.1 moved the state the upgrade test compares with (#653, layer 2), so the 15 declared differences of the folder `src/test/upgrade-state/allowed/` matched nothing and the job "Migrations append-only" failed in the merge queue for every pull request ("listed, but no difference"). As the owner decided on 2026-12-03 ("the folder is emptied at each release"), the 15 files are removed and the folder keeps a `.gitkeep`. The test assertion `ALLOWED.length > 0` contradicted that rule (it made an emptied folder fail) and is replaced by a test that an empty folder reads as no entries; the checks that a difference needs an entry and an entry needs a difference stay unchanged. Nothing empties the folder at a release yet: a release step or a gate that does it is open.
