---
type: log-entry
date: 2026-12-03T22:00
kind: Code
issues: [635]
---

The test of the operator audit entry "names the real cause when the lock does not go in time" (#635) no longer waits for a timer: the process that holds the write lock commits when the test closes its input, so the test takes 0.19 s instead of 1.6 s. The lock is held for the whole command either way; a test shows that a lock released at once fails the test. The other lock test (400 ms, which must be released while the command waits) keeps its timer.
