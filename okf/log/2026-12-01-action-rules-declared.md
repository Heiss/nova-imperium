---
type: log-entry
date: 2026-12-01T17:15
kind: Code
issues: [582]
---

For #582, every action declares its class for the play actions and its journal rule in its feature, next to its input (`input({ kind, journal })`); `ACTION_KIND` and the journal's `INPUT` are made from these declarations, and the hand-pinned copy in the journal test is gone. A test checks that every action of the server has both, and that no rule keeps a field named like a secret. The send action no longer lists `id`, which its input never had ([Own activity](/features/own-activity.md), [Round archive](/features/round-archive.md)).
