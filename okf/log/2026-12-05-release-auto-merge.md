---
type: log-entry
date: 2026-12-05T22:00
kind: Decision
issues: [712, 787]
---

Owner, 2026-12-05 (release 26.12.1, #712): the release pull request is merged by auto-merge when its CI Gate is green, the owner no longer merges it by hand ("warum ich den merge? mach auto-merge"); the merge queue is on and takes it from there, `tag.yml` tags after the push run. Seen on 26.12.1: auto-merge was on and the gate green, but the pull request was not added to the queue until auto-merge was switched off and on again (#787). The repository is public: a pull request text carries only the attribution comment line, no links to the project or the thread and no „Requested by"; the commit trailers stay. The standing brief `.claude/memory.md` says so (delegated by the coordinator). `.claude/loop.md` and [Release loop](/ops/loop.md) still say that the owner merges the release pull request and are to follow.
