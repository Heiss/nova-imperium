---
type: log-entry
date: 2026-12-04T17:30
kind: Code
issues: [654]
---

#654, part 1 of 3 (owner, 2026-12-02: two clocks): the context has a second clock, `ctx.wall`, next to the game clock `ctx.now`. Sessions and login codes, the passkey and authenticator challenges, the rate limits (logins, actions, client errors, action keys), the audit and error log, the mail queue, push, the news and the moderation of players now read the wall clock; production, flights, queues, rounds, rewards and the state stay on the game clock. Nothing changes yet: `wall` is the same clock as `now` until the operator can pause or move the game clock (part 2). A test that passes only `now` gets the same clock for both, so the tests did not change. `src/test/wall-clock.test.ts` is the gate: a file of the wall list that reads `ctx.now` fails, and the wall stays running while `atOneTime` holds the game clock. [V] The list of the wall files is in that test; a new file for sessions, limits, logs, mail or push joins it.
