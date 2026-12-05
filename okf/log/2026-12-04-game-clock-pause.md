---
type: log-entry
date: 2026-12-04T22:10
kind: Code
issues: [654]
---

#654, part 2a: `nova clock pause|resume|status|advance <duration>` (owner, 2026-12-02). The game clock is the wall clock plus a stored skew, or frozen (`src/core/game-clock.ts`); the state is the settings `clockFrozen` and `clockSkew`, read by `createCtx` for `ctx.now`, so the server and the CLI share it. `advance` needs `NOVA_INSTANCE=demo|test` (new setting, production by default; `compose.demo.yaml` sets `demo`). Every command is audited. [V] Not yet built: `advance next|to`, the notice to players while paused and the demo scenarios (part 2b, part 3); see `okf/features/game-clock.md`.
