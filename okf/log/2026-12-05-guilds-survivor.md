---
type: log-entry
date: 2026-12-05T02:36
kind: Code
issues: [624, 579]
---

#624 (owner, 2026-12-01, Q8 of #579): `src/server/game/guilds.ts` is at 100 % in a local Stryker run of `guilds.ts` and `repos/guilds.ts`. Of the three survivors the builder named, two no longer exist on `main` (the markdown-it options and `recheckHolds` were moved or killed by earlier work); the third, the default `except = ''` of `taken`, was an equivalent mutant (no guild has that id). [V] `except` is now `string | null`, `null` meaning „no guild is exempt“, and the repository query uses `id IS NOT ?`; `repos/guilds.test.ts` checks that `null` exempts no guild. `mutation-floors.txt` is not touched. No changelog fragment, no feature switch.
