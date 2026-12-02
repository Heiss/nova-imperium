---
type: log-entry
date: 2026-12-02T08:30
kind: Decision
issues: [606]
---

The owner wants the release loop never to stand still: both subagents always work, and when no issue may be built (the limit of open pull requests of #606, or CI running) they review code, audit security, close gaps in the test pipeline and pay off technical debt, with the aim of better code by modern standards. The result is an issue, and for a small, self-contained finding also a prepared fix on a branch of its own that becomes a pull request only when there is room under the limit; a prepared branch older than a day is rebuilt from `main` ([Release loop](/ops/loop.md)).
