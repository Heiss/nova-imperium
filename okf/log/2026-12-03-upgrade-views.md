---
type: log-entry
date: 2026-12-03T18:40
kind: Code
issues: [653]
---

#653, layer 3 (owner, 2026-12-03): after `docker/upgrade.sh after`, the job `compose` opens every view of the game on the upgraded volume (`e2e-upgrade/views.check.ts`, `pnpm test:upgrade-views`, its own configuration `playwright.upgrade.config.ts`; the file is not a `*.spec.ts`, so it is no spec of the E2E suite and needs no area). The player is the one the last release registered and made admin, so the menu lists every view; the sign-in takes the code from Mailpit as `docker/signin.sh` does. The views are read from the menu, so a new view is covered without a change here. The run fails on a console error, an exception of the page, an answer 5xx, an error toast (`.toast.err`) or an empty view; the 401 of the check who is signed in before the sign-in does not count. Against a fresh local server it passes in about 3 s with 18 views. The job gets `pnpm install`, Chromium and this step (estimated 60 to 90 s, not measured in the CI); on failure the report is uploaded as an artifact. The player is the admin only: the views of another kind of player are not covered.
