---
type: log-entry
date: 2026-12-01T04:30
kind: Code
issues: [556, 114]
---

#556, part B (core rules; parts 4, 5, 6, 8). [E] (owner, 2026-12-01): affordability with floored stocks; powers from a fixed table or an exact calculation, with an equivalence test. [V] Battle units in the order of the game (`inGameOrder`), the frozen battle references of #114 take that order too; raiders draw by the name of the ship type; ships and units read ORDER BY key; `power()` reads a table frozen from `Math.pow` on Node, so no value changes; guild lists ORDER BY rowid. See `okf/architecture/determinism.md`.
