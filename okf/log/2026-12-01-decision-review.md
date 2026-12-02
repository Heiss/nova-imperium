---
type: log-entry
date: 2026-12-01T05:00
kind: Decision
issues: [545, 386, 485, 543, 484, 549, 450, 551, 482, 546, 540, 541, 547, 548, 542, 544, 390]
---

A review of the decisions of 2026-11-28 to 2026-12-01 found contradictions and gaps; the owner decided them (2026-12-01). The loop merges its own pull requests (O4), so „merged means confirmed“ for the Lexicanum (#545) and the desktop view (#386) would confirm without the owner: such pull requests get the label `owner-review` and only the owner merges them. The decisions live on the branch of #485 until it is merged, while the loop reads `main`. Releases with a database migration or a change of the base image (#543, #484) wait for a green complete night run with the mutation tests; the owner sees the rest as covered by the tests of the migrations and the E2E suite. The work starts with a safety net: the error reports of #549 and the keys of #450 stored durably (#551), since a restart between a send and a repetition of #482 would run an action twice; then #546, #540 and #541, #547 and #548, then #542 to #544 and the features. Sharing in #540 is judged by a heuristic of known devices and browser versions, so one person on a PC and a phone is no case. #390 names the tag `v3` ([Release loop](/ops/loop.md)).
