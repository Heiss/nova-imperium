---
type: log-entry
date: 2026-12-01T23:55
kind: Decision and code
issues: [627, 309]
---

A pull request runs no mutation job any more (owner, #627): „Detect changes“ answers `mutation=false` for every pull request, of `main`, a hotfix branch or a group of the queue, so only the fast checks, unit with coverage and E2E run. Mutation runs only at night on `main`, complete; a missed floor opens „Mutation floor missed on main“, fixed first the next morning. The partial run of #309 and the complete run for a configuration change are gone from pull requests ([Mutation runs of a pull request](/ops/testing/mutation-partial.md)).
