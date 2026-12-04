---
type: log-entry
date: 2026-12-03T21:00
kind: Code
issues: [710, 697, 701]
---

#710 (follow-up of #697 and #701; owner, 2026-12-03): the packages of the loop queue put stage 1 first. `blocks-ci`, a security bug, a red nightly run and a red security update of Renovate come before the existing own pull requests, and a new package of stage 1 is proposed even with four own pull requests open: the limit may be exceeded by exactly that one package (with four open one is proposed, not a second; with room, packages of stage 1 fill it and one more may go over [V]), and once the limit is reached no package of stage 2 or later is proposed. The limit of three packages stays. Before, the existing own pull requests came before stage 1, so with four open the loop never started a `blocks-ci` or security package. `.claude/loop.md` and `okf/ops/loop.md` say the same; `src/test/loop-packages.test.ts` and `src/test/loop-queue.test.ts` cover four own pull requests with a `blocks-ci` issue.
