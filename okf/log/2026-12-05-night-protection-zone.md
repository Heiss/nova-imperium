---
type: log-entry
date: 2026-12-05T18:10
kind: Code
issues: [519, 502, 504]
---

#519 (owner, 2026-11-30), follow-up of #502 and #504: the night protection holds in the time zone of the server instead of a fixed Europe/Berlin. Node reads `TZ` (UTC without it); `compose.yaml` passes `TZ: ${TZ:-Europe/Berlin}` so that a running server does not jump from Berlin to UTC with the update (coordinator, 2026-12-05; the proposal of the issue was `${TZ:-UTC}`) [V], a server without `TZ` outside Compose runs in UTC (owner, #519); `docs/operations.md` and `.env.example` name it. `nightAttackRefusal` takes the zone, `hourIn` reads the wall clock of a zone (one formatter per zone), the state carries `timeZone` (a state part of its own, `server/game/night-protection.ts`), the browser form refuses with the same zone, and the explanation of each night setting in the admin panel names it. The timing switch is labelled „Timing für Verbandsangriffe“ (An/Aus, default An as before). Tests: UTC and Europe/Berlin, 00:30 local time refused in winter and summer, both changes of daylight saving time, a window over midnight. The Node image ships the full ICU data, so no `tzdata` package is needed [U: not checked on the image here]. The corrected text is in [Holding and ACS](/features/holding-acs.md).
