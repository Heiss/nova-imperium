---
type: log-entry
date: 2026-11-29T02:52
kind: Fix
issues: [502]
---

Follow-up to #502: when union timing is off, the fleet form hides the arrival field and the server derives the common arrival from the leader's chosen speed. A client still supplying an explicit date receives a refusal. Existing unions remain joinable.
