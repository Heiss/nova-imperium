---
type: log-entry
date: 2026-12-01T20:30
kind: Decision
issues: [606, 387]
---

The owner decided that the open pull requests are merged one at a time and that only the pull request that is next to merge runs CI, so that runners are not spent on runs a later merge outdates (#606): the loop keeps the others as drafts, CI skips drafts, and older runs of a branch are cancelled. Unit and E2E tests stay complete in a pull request (#387) and mutation stays partial in a pull request and complete at night.
