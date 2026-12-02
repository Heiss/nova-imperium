---
type: log-entry
date: 2026-12-01T03:00
kind: Decision
issues: [547, 387, 548, 549, 486, 351]
---

The owner on the release loop (2026-11-30). #547: the loop releases by itself when the CI is green, bundles related issues into a release of at most 5 features, merges Renovate's patch and minor updates and asks about a major one, never stops but waits for new work, and writes its questions into the issues (a section „Offene Fragen“, the label `frage-owner`, `ready` removed) for the owner to answer in another session; the tags are the version and `latest`, no `stable` any more, `nightly` from `main` and `v3` from `develop/v3`. The questions in the issues apply at once (`.claude/loop.md`); the rest replaces the release on the owner's word of #387 once built. #548 (O25): a completion issue per release and hotfix, hotfixes watched, a declined retrospective, a wait for the owner. #549: errors reach GitHub through a GitHub App with only „Issues: write“, connected once by an admin, its token hidden and used for nothing else, every instance reporting to this repository, technical data only without persons, one issue per kind of error, and an admin switch for automatic reports; it replaces the export of the error log before a release. #486 and #351 follow the new tags ([Release loop](/ops/loop.md)).
