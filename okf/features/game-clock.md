---
type: feature
title: Game clock that can be paused
description: The operator stops, resumes and (on demo and test instances) fast-forwards the game time with `nova clock`; the wall clock keeps running (issue #654).
---

# Game clock that can be paused

Issue #654 („Geklärt“, owner, 2026-12-02 and 2026-12-03). Two clocks: the
game clock `ctx.now` (production, flights, queues, rounds, rewards) and the
wall clock `ctx.wall` (sessions, login codes, rate limits, audit and error
log, mail, push; part 1, #746).

# Decisions

* **[E]** `nova clock pause|resume|status`: while paused, game time stands
  still; players can still act, their actions are taken at the frozen game
  time and run on once the clock resumes. After `resume` the game continues
  from the moment of the pause (owner, 2026-12-02).
* **[E]** `nova clock advance <duration>`; no rewind (owner, 2026-12-02).
* **[V]** The state is two settings, `clockFrozen` (game time the clock stands
  at, 0 = running) and `clockSkew` (ms the game clock is ahead of the wall
  clock while it runs), in the database, because the server and `nova` are
  separate processes. `createCtx` reads it for `ctx.now` unless a test passes
  its own `now`; the server notices the commit of `nova` at the start of a
  request or a beat (`noticeOtherWriters`). `src/core/game-clock.ts` holds the
  pure rules (pause, resume, advance, `parseDuration`).
* **[V]** `advance` is refused unless `NOVA_INSTANCE` is `demo` or `test`
  (production by default; `compose.demo.yaml` sets `demo`). Pause and resume
  work everywhere. Every command is audited (`source: operator`,
  `clockPause`, `clockResume`, `clockAdvance`).
* **[V]** A duration is `90s`, `15m`, `3h`, `2d` or a chain (`1h30m`), more
  than zero, at most one year.

# Open

* Part 2b: `advance next [fleet|build|research|round]` and `advance to <time>`
  with the catch-up tick in time order (#556), and the notice to players
  while paused (text not decided yet, owner, 2026-12-03: decided when built).
* Part 3: the demo scenarios with jump marks.
