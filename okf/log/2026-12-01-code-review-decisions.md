---
type: log-entry
date: 2026-12-01T06:30
kind: Decision
issues: [520, 538, 540, 541, 546, 549, 550, 551, 552, 553, 554, 555, 575, 576, 577, 578, 579, 580, 581, 582, 583, 584, 408, 409]
---

The owner answered the questions the release loop collected overnight (#520, #538, #540, #541, #546, #549, #550, #551, #552, #553, #554, #555; each has its „Geklärt“ comment, several change what was built). The „journalled booking“ of pattern 3 in #546 had no source and was dropped; the economy gets three bounded contexts with a booking of every change of a stock instead (#575). A review of the code for changes that need edits by hand, weak gates and blocking work led to: battles in a worker thread and the highscore pass in the clock (#576); research on OPAQUE so that the server never sees passwords, with no interim change (#577); account deletion by participant ids and a declaration per table (#578); feature switches enforced on the server and tested (#579); stricter TypeScript and type-aware lint, the large rules as ratchets (#580); one place per rule with client pre-checks (#581); fewer hand-kept registrations and a CI setup action (#582); generated row types and column maps (#583); and normalization rules R1–R6 with a CI schema test, each schema change tested by the owner on staging before production (#584). The rebuild of the state on every poll was already covered by #408 and #409.
