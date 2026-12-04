---
type: log-entry
date: 2026-12-04T23:42
kind: Docs
issues: [616]
---

#616 (owner, 2026-12-01): `README.md` is a short entry again: three sentences, the quick start, the links to the website and the guides, the licence, and three badges (CI of `ci.yml` on `main`, latest release, licence). „What is in it“ and „Quality“ are gone; their content lives in `docs/getting-started.md`, `docs/development.md` and the OKF. [V] `src/test/readme.test.ts` checks that every relative link of the README exists, that the guides are linked, that the badges point at this repository and that the file stays short. `docs/development.md` was checked against the current rules and needed no change. No changelog fragment (label `kein-changelog`), no feature switch.
