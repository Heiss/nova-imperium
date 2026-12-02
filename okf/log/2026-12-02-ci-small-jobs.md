---
type: log-entry
date: 2026-12-02T23:00
kind: Code
issues: [610]
---

#610 (owner, 2026-12-01): the small jobs of the CI are fewer and the flaky tests are reported. [V] „Secrets and dependencies“, „Workflow lint“ and „ReDoS lint“ run as one job „Secrets, dependencies, workflows and ReDoS“ (`static`), with one proof for a push; the documentation website stays its own job, because its proof says that the site was built. `scripts/flaky-report.ts` and `flaky-report.yml` report, weekly and read only, the tests that failed in an earlier attempt of a run that then succeeded. See `okf/ops/testing/unit-and-ci.md` and `okf/ops/testing/push-proofs.md`.
