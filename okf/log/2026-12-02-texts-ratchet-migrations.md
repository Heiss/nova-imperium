---
type: log-entry
date: 2026-12-02T22:00
kind: Decision
issues: [546, 578, 570, 590]
---

The owner exempted the migrations folder from the ratchet of German texts (pattern 2 of #546), as pattern 8 already does: a migration is frozen and matches stored data as it was written, like the report titles that the migration of #578 searches to find the participants of old reports. Bundle B (#570, #590) builds the exemption in `scripts/pattern-checks.ts` ([Code checks](/ops/code-checks.md)).
