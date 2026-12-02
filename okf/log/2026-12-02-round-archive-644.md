---
type: log-entry
date: 2026-12-02T10:00
kind: Decision
issues: [644, 642]
---

#644 (a CI run of #642: the E2E of the provisional report timed out waiting for an `/api/state` that names the late player): the cause is not found and not reproducible locally (single worker, headless shell, CPU load, the whole file in CI order). Excluded: a cache of the player list (`players.all()` has none), a stop of the admin's poll (only a 401 or a hidden page stops it; measured 15 states per minute with the report open), the read limit (about 15 of 120 per minute). [V] The spec no longer swallows a failing `r.text()`: it notes every `/api/state` response (status, whether it names the player, a body error, a failed request) and fails after 45 s inside the unchanged test timeout with that list. `src/server/http/round-archive-644.routes.test.ts` is a guard that is green today: the next state of the admin names an account that registered after the new round started, with the preview open. The issue stays open until a red run shows the evidence ([Round archive](/ops/testing/e2e.md) is not changed).
