---
type: log-entry
date: 2026-12-01T00:45
kind: Decision
issues: [556, 377]
---

A code review for determinism found eight gaps on `main` (#556, not built yet): two clock readings per action, a catch-up tick that reads its due list once, ties of the same second ordered by a random id, unit order from object keys and SQL without `ORDER BY`, affordability on unrounded stocks, `Math.pow` across engines, a daily state that reads the clock twice and guild lists without `ORDER BY`. The owner decided the rule changes the same night: ties go return → hold → arrival, then the earlier start, then a sequence number, and a planned union start runs after the arrivals of its second (fits #377); affordability is checked on floored stocks like the display; `Math.pow` gives way to a fixed table or an exact calculation with an equivalence test of server and client. The other five are corrections without a rule change [V].
