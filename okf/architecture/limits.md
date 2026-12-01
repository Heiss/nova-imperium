---
type: Architecture
title: Limits and shared checks
description: Every limit is one constant in src/core, server and client ask the same check function and show the same words; the ratchet of the bounds still written as numbers (#581, part 1).
tags: [architecture, limits, checks, core, ratchet]
status: draft
---

# Why

The review of the code on 2026-12-01 (#581) found the same limit written
by hand in many places (the player name 20 in about 16), texts that write
the numbers themselves, and server checks the browser does not ask before it
sends.

* **[E]** (owner, 2026-12-01) Every limit is one constant in `src/core`;
  server and client call the same check function (`*Error`) and show the
  same message.
* **[E]** No numeric literal as a bound in `str()`/`int()` and in the Svelte
  attributes `maxlength`, `minlength`, `min`, `max`.
* **[E]** The client asks every server check that has a core function before
  it sends (a ratchet from 32 missing pre-checks; a later part).

# Part 1

* **[E]** The name of a player: `MIN_PLAYER_NAME` and `MAX_PLAYER_NAME` in
  `src/core/player-name.ts`, with `playerNameError` and its words
  `PLAYER_NAME_ERROR`. The server cuts every name it gets to the maximum (the
  registration and every lookup by name: login, friends, private messages,
  the attack union) and refuses a shorter one at
  the registration; the registration form asks the same check before it
  sends, and every name field takes `maxlength` from the constant. The
  planet name at the registration is cut to `MAX_PLANET_NAME`.
* **[E]** The profile of a guild: the words of its refusals
  (`PROFILE_ERROR`) and the profile as typed (`typedProfile`) are in
  `src/core/guild-checks.ts`, next to its limits; the words take the numbers
  from the constants. The server no longer cuts tag and name before the
  check (it cut at 30 and 100, beyond the limits, so the outcome is the
  same: too long is refused). The form of the guild asks `profileError`
  before it sends and takes `minlength`/`maxlength` from the constants.
* **[E]** `scripts/literal-bounds.ts` (`pnpm lint:bounds`, the CI against
  `HEAD^1`) counts per file of `src/client`, `src/core`, `src/features` and
  `src/server` the bounds written as numbers: any argument after the first of
  `str` and `int`, and a number in `maxlength`, `minlength`, `min`, `max` of a
  Svelte component. `literal-bounds.txt` holds today's findings (79 on
  2026-12-01, after part 1) and may only shrink; a raise passes only with the
  label „owner-review“. It runs on `scripts/ratchet.ts`, the mechanics of
  #546 (taken over unchanged from its pull request, #567), which #587
  unifies. ESLint does not see the Svelte files, hence a script.
* **[V]** The lower bounds 0 and 1 of `int` count as well; the later parts
  name them or decide they are no limit.

# Later parts [V]

* 2: the limits of the admin (ban, reason, announcement, the lengths of
  ids), after #570 and #574.
* 3: no digits in refusal texts, `texts.de.ts` descriptions and the formula
  texts of the Lexicanum; the numbers interpolated from the constants.
* 4: one table of the texts of a busy queue in core.
* 5: the ratchet of the missing pre-checks (32), the fleet preview.
* 6: the ratchet of the `fail()` calls without a core check.
