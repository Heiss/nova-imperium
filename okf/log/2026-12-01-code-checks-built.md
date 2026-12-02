---
type: log-entry
date: 2026-12-01T03:00
kind: Code
issues: [546, 543, 542]
---

The first code checks of #546 are built, as ratchets that may only shrink: names shorter than 4 characters and short feature keys (`name-floors.txt`, property names counted too as the owner decided, 39,346 today, #543), the files of `src/core` that exactly one feature imports (`core-single-use.txt`, 14 today, #542), two boundary rules for the client parts `*.client.ts`, and a hint, not a gate, on a feature pull request that changes production files in more than 4 directories outside its feature folders. A raised line passes only with the label `owner-review` (owner). `pnpm check` and the CI run them ([Code checks as ratchets](/ops/code-checks.md)).
