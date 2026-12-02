---
type: log-entry
date: 2026-12-02T15:00
kind: Decision and code
issues: [591, 592, 623]
---

Review of #591 and #592. [V] The ratchet of the type escapes no longer exempts a name: `counted()` skipped every path ending in `.gen.ts` or `/test-helpers.ts`, so a committed file renamed to `x.gen.ts` hid any number of escapes; generated files are ignored by git and never part of a change, and only `src/server/test-helpers.ts` stays out. The build check of #592 answers 409 only to a call that names another build: a call without the header passes, so a tab opened before the deploy (which has no way to recover from a 409) and a browser that reports on its own, like the reports of the content security policy (#623), are not refused. Tests: `src/test/type-escapes.test.ts` and `src/server/http/build.test.ts`.
