---
type: log-entry
date: 2026-11-30T23:30
kind: Decision
issues: [351, 160, 155, 158, 233, 170, 236, 200, 348, 349, 356, 381, 371, 368, 529, 530, 263]
---

The owner decided the open points of v3 and of the open-points list (2026-11-30). v3 (#351): the branch `develop/v3` with the CI of a pull request and no night run, the image tag `nightly-v3` built each night when the head of the branch is green, `main` merged into it after every release; the test features are switched per round and at once, the yes of the dialog counts for the server with an audit entry, the marks show only in the release notes, every feature starts as Alpha, interface changes are no test features; besides #160, #155 and #158 also #233, #170, #236 and #200 are test features; the texts are confirmed ([v3](/ops/v3.md)). The rest of the work on #348, #349 and #356 needs no switch. The test times: all stages of #381, #371 after a measuring run, `.claude/loop.md` as documentation; #368 ready. The open points: O1 (no systemd unit), O2 (6 characters stay), O3 (the ranges confirmed) and O16 (the text as built) settled; O17 („gelöschter Spieler“) in #529 and O24 (the release pull request lists its scope) in #530; O25 gets a proposal of the assistant. TypeScript 7 (#263) waits for the tools ([Open points](/open-points.md)).
