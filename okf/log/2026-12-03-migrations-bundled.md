---
type: log-entry
date: 2026-12-03T10:00
kind: Decision
issues: [606, 697]
---

The owner dropped the migration rules of #606: a migration no longer stays alone in its pull request, and a release may hold more than one. The IDs, the append-only gate, the checked backup before each migration and the tested way back protect enough, so the queue script of #697 needs no migration detection ([Release loop](/ops/loop.md)).
