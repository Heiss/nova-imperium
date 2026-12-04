---
type: log-entry
date: 2026-12-04T23:40
kind: Code
issues: [483, 324]
---

#483, D3 (owner, 2026-11-28; 2026-12-03: no HTTP test endpoints): the E2E helpers `seed`, `inviteLink` (so `register`) and the read of the planets of an area (`ownArea`) run in the Playwright worker, not in a `node` process per call. `e2e/in-process.ts` opens the SQLite file of the server once per worker (WAL, as `e2e/seed.ts` and `nova` do) and calls the seed frame (`e2e/seed-frame.ts`, the frame of #324 split out of `e2e/seed.ts`, which stays for the mail server) and `runCommand` for `invite`, audit entry included. [V] The parts of the seed command load once per worker; `inviteLink` is async now (two call sites). `e2e/area-planets.ts` is gone. Measured locally on 2 specs (11 tests): 27.3 s before, 18.0 s after; the whole desktop and phone suite passed in 16.8 min on a 4-core machine.
