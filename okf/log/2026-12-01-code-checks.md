---
type: log-entry
date: 2026-12-01T01:30
kind: Decision
issues: [542, 543, 546]
---

The owner on machine checks for the problems of #542 and #543 (2026-11-30), as the first step before any move (#546): names of at least 4 characters (ESLint `id-length` with a short list of exceptions, and a guard test for the folders under `src/features/` and the catalog keys), enforced as a ratchet that may only fall and becomes a hard error at zero; a file in `src/core` that only one feature imports is an error, with a ratchet list of today's cases; a feature imports only `src/core` and its own folder, `*.server.ts` never reaches the client; and a hint, not a gate, on a pull request that changes production files in many directories outside its feature's folder. This changes the minimum length of #543 from the proposed 3 to 4.
