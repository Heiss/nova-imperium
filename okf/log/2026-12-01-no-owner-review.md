---
type: log-entry
date: 2026-12-01T18:45
kind: Decision
issues: [547, 554, 584, 594, 546, 555, 587]
---

The owner reviews no pull request any more; this replaces the label `owner-review` of #547. The release loop merges a pull request itself once its own review with the code-review skill leaves nothing open and the CI Gate is green. Every finding of that review is first caught by a deterministic test or gate that fails, generic where possible so that it finds the pattern everywhere, and only then fixed. A ratchet or budget is never loosened by the loop; an OKF change adds an [E] only with its source (#554). Schema changes and the scratch image need no test of the owner on staging: a green complete night run and the upgrade tests are enough (#584, #594). Where #546, #555 and #587 name `owner-review` for raising a ratchet, only the owner can raise it.
