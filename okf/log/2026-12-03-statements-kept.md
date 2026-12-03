---
type: log-entry
date: 2026-12-03T19:00
kind: Code
issues: [480, 699, 684]
---

#480, slice D1 (owner, 2026-11-28; built first on 2026-12-03): the repositories no longer compile a statement at every call. `assembleRepositories` gives them a view of the connection whose `prepare` keeps the statement of a text for the life of the database; the calls that switch a statement (`pluck`, `raw`, `expand`, `safeIntegers`) get a kept statement of their own per mode, `bind` a fresh one, and a further change on a kept mode statement (`pluck()` and then `raw()`) answers a statement of its own, so the shared one never changes (review of #699), and a list in `IN (…)` is not kept beyond 2,000 texts ([Performance audit](/architecture/performance-audit.md)). It is a statement cache by text, not the statements written into `make` of each repository: the effect is the same and the 270 call sites stay. Measured on the state budget (20 players × 9 planets): prepares per `stateFor` 1,096 → 7, 1,914 → 7, 2,206 → 7 (shown system, heavier universe); the statements run are the same (1,095, 1,913, 2,205), so the behaviour is unchanged. `budgets.json`: prepares 7, milliseconds 40 → 20 and 60 → 30. `stateFor` with a shown system 21–25 ms → 9–10 ms and 31 ms → 14–16 ms in the heavier universe; the arrivals test of #684 ("measures 1000 arrivals", no coverage) 20 s → 14 s. The state-budget test now counts the statements by the prototype of the statement, since a kept statement made before the count runs inside it.
