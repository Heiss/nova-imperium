---
type: log-entry
date: 2026-12-03T16:35
kind: Code
issues: [483]
---

#483, D6 (owner, 2026-12-03): both E2E jobs (the parts of the full run and the parts of a pull request) cache the browsers of Playwright (`~/.cache/ms-playwright`) under a key made of the runner's system and the version of Playwright. With a cache the job installs only the system libraries (`playwright install-deps chromium`, apt, every run); without one it downloads the browser as before (`install --with-deps chromium`). The step took 17 to 34 s in every part; the gain is the download of the browser (the part that apt does is not cached). `src/test/ci-scope.test.ts` checks both jobs.
