---
type: log-entry
date: 2026-12-05T01:50
kind: Code
issues: [712]
---

#712 (release focus), owner, 2026-12-05: the release count of a month starts at 1, not at 0 (a first release `.0` made no sense). `nextVersion` in `scripts/changelog.ts` gives `.1` for the first release of a month; the tags up to `26.12.0` stay as they are and `release.sh` and `release-pr.sh` still accept a `.0` tag when they compare versions. The month is written without a leading zero (`27.1.1`), as before. Test in `src/test/changelog.test.ts`; the rule is in `okf/ops/branching-release.md`.
