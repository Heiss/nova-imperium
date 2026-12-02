---
type: log-entry
date: 2026-12-01T14:00
kind: Decision
issues: [553, 565, 572]
---

The repository belongs to a personal account, and GitHub offers merge queues only to repositories of an organization [U whether this still holds]. The owner decided that, if the option is missing, the release loop itself is the serial queue: it updates only the next pull request with `main`, waits for its CI Gate, merges it and takes the next (#553). No move to an organization and no external service; the up-to-date rule stays on, the `merge_group` part of #565 stays, and Renovate's security pull requests of #572 go first.
