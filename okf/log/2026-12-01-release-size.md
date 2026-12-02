---
type: log-entry
date: 2026-12-01T04:30
kind: Decision
issues: [547]
---

The owner changed the rhythm of the releases the same day (2026-12-01, #547): no daily release; a release goes out when about 5 topics are complete, so the changelog is well filled, and at the latest 7 days after the last release with what is complete then; it is made from the head of `main` with a green CI Gate, independent of the night run; no release without a complete topic. The releases at once for an error in the live game, a balance change, a security hole or a risk of lost data stay ([Release loop](/ops/loop.md)).
