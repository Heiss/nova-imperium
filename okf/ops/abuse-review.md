---
type: process
title: Abuse review of features
description: Before a feature goes in (and again for existing ones) its abuse potential is checked, alone and in combination with other features; a mandatory section "Abuse potential" holds the result.
---

# Abuse review of features

* **[E]** Owner, 2026-12-05: besides the regular security audits
  ([Security measures](/security/review.md)) every new feature, and every
  existing one in a retroactive audit, is checked for **abuse potential**:
  players keep finding gaps in the logic and use them to gain an unfair
  advantage. The check comes **before** a feature is introduced, not after the
  first exploit.
* **[E]** (owner, 2026-12-05) The check covers the feature alone **and its combinations with other
  features**: is there a mix that gives an advantage which fair play does not
  intend? Example from the early game: fleets and resources were „hidden" by
  sending them to far-away targets (out of reach of attacks and espionage).
  The same pattern, new features that let something disappear, wait out or
  cross a protection, belongs to the question.
* **[V]** Questions to ask, each answered with a rule or with „no
  problem, because …": can the player hide, park or shield assets (fleet,
  resources, a planet) beyond the reach of other players? Can an action be
  repeated, queued, cancelled or raced to gain or save resources (loops, round
  trips, cancel refunds, rounding)? Can two accounts, a guild or a buddy feed
  one another (multi-accounting, pushing)? Does a protection (newbie
  protection, holding, pause, switch off) stop others without a cost for the
  one who uses it? Can a timing rule be played (clock, pause, queue order,
  simultaneous events)? Can input that the browser does not offer (a script,
  edited request) do more than the interface? Which of the existing features
  does it combine with, and what does each pair allow?
* **[V]** Finding abuse is judgment work, not something a test discovers:
  it needs a review that plays the opponent (red team) over the feature and
  its combinations with the existing ones. CI can only prove that the review
  was written down (`pnpm lint:abuse`), not that it was good.
* **[V]** Every gap that is found gets a rule (a limit, a cost, a ban of the
  combination), decided like any other game rule (Geklärt, owner for game
  values), and a deterministic regression test in the CI gate that plays the
  abusive sequence through (for example: send the fleet to a far target and
  assert that it is still reachable or still counts) and fails if the gap
  opens again. The section names the test.

## Where it lives

* **[V]** Issue: the feature form has the required field „Abuse potential";
  the „Geklärt" comment (`.claude/loop.md`, Clarify an issue) answers it.
* **[V]** OKF: every page in `okf/features/` has a section
  `## Abuse potential` with the result (what was checked, which
  combinations, which rules close the gaps; or „None: <reason>"). The pull
  request template has a checkbox.
* **[V]** CI: `pnpm lint:abuse` (`scripts/abuse-review.ts`) is a ratchet like
  [Code checks](/ops/code-checks.md): the pages without the section stand in
  `ratchets/abuse-review.txt`, a list that may only shrink. A new feature page
  without the section fails; auditing an old page removes its line.
* **[V]** Retroactive audit: tracked in one issue (#778); each
  audited feature page gets its section and leaves the ratchet. A combination
  that gives an advantage is its own issue with a test.
* **[V]** Pages of ideas that are collected but not yet designed (`v3-*`, status draft) that landed on `main` before this rule stand in the ratchet too; each gets its section when it is designed, before any of it is built.
