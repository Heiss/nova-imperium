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
  attributes `maxlength`, `minlength`, `min`, `max` (#581, owner,
  2026-12-01).
* **[E]** The client asks every server check that has a core function before
  it sends (a ratchet from 32 missing pre-checks; a later part; #581, owner,
  2026-12-01).

# Part 1

* **[E]** The name of a player: `MIN_PLAYER_NAME` and `MAX_PLAYER_NAME` in
  `src/core/player-name.ts`, with `playerNameError` and its words
  `PLAYER_NAME_ERROR`. A shorter or longer name is refused with a message,
  by the registration form before it sends and by the server, never cut
  (owner, 2026-12-01). A lookup by name (login, friends, private messages,
  the attack union) takes the name uncut, so a longer one names nobody:
  `playerNamed` (`src/server/game/player-named.ts`, owner, 2026-12-03) answers
  a name over the limit like an unknown one, without a database query; the
  friend request, the private messages, the attack union, the login and the
  journal input all use it.
* **[E]** Names count grapheme clusters, not UTF-16 units (#581 option 2,
  owner, 2026-12-02): `graphemeCount` in `src/core/graphemes.ts`
  (`Intl.Segmenter`) is used by `playerNameError` and `planetNameError`, on
  server and client, after `clean()` in both (clean, then count). 11 emoji
  are 11 characters; a letter with combining marks, a flag and a joined emoji
  are one. The fields of player and planet names have no `maxlength` (it
  counts UTF-16 units and would refuse a valid name); the core check refuses.
  `clean()` keeps U+200D only between two pictographs (a skin tone or U+FE0F
  may stand before it), so a family stays one grapheme; anywhere else it is
  removed as before (#618). [V]: that exception. Before the text is segmented it
  is held to `MAX_UNITS_PER_GRAPHEME` (15, the longest RGI emoji sequence: a
  couple kissing with two skin tones) UTF-16 units per allowed grapheme, so a
  flood of marks or joiners is `long` and a text of 64 KB is not segmented [V].
  Names are compared without U+200D (`nameKey` and `byName`): accounts made
  before `clean` kept the joiner have names without it, no migration [V].
  `MAX_USER_ID` and `FIRST_CASE_ID` are in `src/core/ids.ts`. The other text limits
  (messages, guild texts) keep `maxlength` and UTF-16 units; not trivial
  to change, left alone.
* **[V]** The name of a planet or moon follows the same rule (owner,
  2026-12-01, as a proposal): `planetNameError` refuses an empty and a too
  long name with `PLANET_NAME_ERROR`, in the dialog „umbenennen“, at the
  registration and on the server. The words „Der Name darf höchstens …
  Zeichen haben.“ are [V].
* **[V]** The profile of a guild (the rule of #581 applied to it): the words of its refusals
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
* **[E]** The lower bounds of `int` (0, 1) count as limits as well (owner,
  2026-12-01): the later parts give each a constant in core.

# Later parts [V]

* 2: the limits of the admin (ban, reason, announcement, the lengths of
  ids), after #570 and #574.
* 3: no digits in refusal texts, `texts.de.ts` descriptions and the formula
  texts of the Lexicanum; the numbers interpolated from the constants.
* 4: one table of the texts of a busy queue in core.
* 5: the ratchet of the missing pre-checks (32), the fleet preview.
* 6: the ratchet of the `fail()` calls without a core check.
