---
type: log-entry
date: 2026-12-02T16:00
kind: Decision and code
issues: [559]
---

Review of #559: the lint rule of the clock was easy to bypass, and it read only `*.test.ts` and `e2e/*.ts`. [V] It now catches `globalThis.Date.now()`, `Date['now']()`, a reference to `Date.now`, a destructured `now`, `new globalThis.Date()`, `Date()` and `Reflect.construct(Date)` without arguments, besides the bare forms, and it covers `src/test/**`, every `test-helpers.ts` and the E2E helpers: a helper can no longer read the real clock for any test. `src/test/clock-lint.test.ts` reads the effective configuration of real files with the ESLint API and runs the selectors on each form; a date made of a value (`new Date(0)`, `Date.UTC`, `Date.parse`) passes.
