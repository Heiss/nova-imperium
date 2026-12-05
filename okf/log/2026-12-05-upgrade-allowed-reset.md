---
type: log-entry
date: 2026-12-05T19:30
kind: Code
issues: [653]
---

#653, layer 2: after the release 26.12.1 the tag the upgrade state is compared with moved, and every entry of `src/test/upgrade-state/allowed/` listed a difference that was part of the release now, so the job „Migrations append-only“ failed for every pull request („listed, but no difference“). The folder is emptied (`.gitkeep` keeps it in Git), as its comment says it must be at each release, and the test that read the folder no longer demands one entry at least: an empty folder is the state right after a release. The reset is still a manual step of the release; a release-flow change is proposed in the issue of this fix [U].
