---
type: log-entry
date: 2026-11-30T23:30
kind: Fix
issues: [514]
---

#514 fixed with the owner's decisions of 2026-11-30: the side panel of the Lexicanum takes the focus only when a different article opens, not on every render of the list. Before, the clock rendered the list every second and the panel took the focus each time, so the planet choice closed by itself and no field of the list kept the focus. E2E `e2e/lexicon-focus.spec.ts`: the planet choice and a number field of the shipyard keep the focus over the ticks while the panel is open, another article takes it, and the other planet is chosen with the panel open.
