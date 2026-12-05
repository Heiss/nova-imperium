---
type: log-entry
date: 2026-12-05T14:05
kind: Code
issues: [368]
---

#368 (owner, 2026-11-30): a guard over `e2e/` refuses the wait on a replaced node as the sign of a render (a `data-mark` on a node, `waitForReplaced`, `waitForRedraw`); a test learns of a render from what the page shows, with `pollRender` of `e2e/helpers.ts`. `src/test/e2e-render-sign.test.ts` holds the patterns, their own cases and the reasoned list of exceptions; the one case left is the box of the play time in `e2e/playtime.spec.ts`, which is drawn anew by „Aktualisieren“ [V]. The rule is in [E2E tests](/ops/testing/e2e.md).
