---
type: log-entry
date: 2026-12-01T13:20
kind: Code
issues: [582, 235]
---

Part B of the hand-kept registrations (#582): a test fails for every literal `data-act` of the client without a handler („data-act "foo" in Fleet.svelte has no handler“), where the dispatch ignored such a click silently; and the allow-list of the journal of the round (#235) `satisfies Record<ActionName, Spec>`, so a new or renamed action without its entry is a compile error. The pinned copy of the action kinds stays.
