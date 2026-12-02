---
type: log-entry
date: 2026-12-02T23:30
kind: Decision
issues: [546]
---

The owner decided question 1 of the ratchet of the short names (#546): the migrations are not checked, and an allow-list `ratchets/name-allowlist.txt` names the properties that the code does not choose (`sql`, `key`, `due`, `ok`, `msg`, `to` and the short keys of the game's types); only a property of that name is exempt, and a name new on the list needs the label `owner-review`. The owner also dropped the size ratchet of `src/client/main.ts`: its script, CI step and `pnpm lint:size` are gone; the other ratchets and budgets stay ([Code checks](/ops/code-checks.md)).
