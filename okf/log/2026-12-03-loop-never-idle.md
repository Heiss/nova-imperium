---
type: log-entry
date: 2026-12-03T12:00
kind: Docs
issues: [547]
---

Owner's review of the night (2026-12-03, extends the rule of #547 that an owner question blocks nothing, relayed by the coordinator; no comment on GitHub to cite, so the rule is [V]): the release loop no longer ends a turn without a server-side wake. A session-local cron (`/loop`, `CronCreate`) is lost on a restart and does not count; before every turn end the main agent arms one `send_later` wake of about 50 minutes unless one is pending; while an owner answer is pending both builders take the topics of step 4 at once and the main agent goes on with everything the question does not block. `.claude/loop.md` step 5 and [Release loop](/ops/loop.md).
