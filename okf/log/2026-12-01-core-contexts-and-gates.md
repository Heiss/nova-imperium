---
type: log-entry
date: 2026-12-01T07:00
kind: Decision
issues: [586, 575, 587, 546, 555, 580, 540, 572]
---

The owner decided that `src/core` is cut into 16 bounded contexts, each a folder with one public `index.ts`, layered from kernel to texts and enforced by dependency rules generated from one table, cycles counted with type-only imports (#586, not built yet; #575 first). Every decided rule gets a gate where a machine can check it: one ratchet mechanism for all ratchets (lowering free, raising with `owner-review`, each rule naming its OKF line), no skipped tests, a contract test per component, counted escape hatches (`eslint-disable`, `@ts-ignore`, `Stryker disable`, `{@html}`), the gaps of the CI Gate closed, and review aids for the rules that need judgement (#587; it takes in the ratchets of #546, #555 and #580). The same morning the owner settled the rest of #540 (the proxy check only warns) and #572 (label `security`, the release App gets „Dependabot alerts: Read“).
