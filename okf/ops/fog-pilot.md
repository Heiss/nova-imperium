---
type: process
title: Pilot "Map the fog"
description: A pilot in the release loop for larger features - explore the unknowns before „Geklärt“, slice by verifiable behaviour, audit the decisions made while building - with the attack union as the worked example and how the pilot is measured.
tags: [loop, process, pilot]
status: draft
generated: { by: claude-code/web, at: 2026-12-01T23:30:00Z }
---

# Pilot "Map the fog"

* **[E]** The owner wants to try dzhng's approach of mapping the unknowns
  before building, cutting the work by verifiable behaviour and auditing
  the decisions an implementer made (owner, 2026-12-01). The question of
  the pilot: does it improve the results and lower the tokens overall,
  because less is reworked and fewer iterations are needed?
* **[E]** Scope: the next five larger features (owner, 2026-12-01), each
  marked with the label `pilot-fog`. A larger feature touches several game
  rules, or the interface and the server together. A clear bug fix keeps
  the short way of the [Release loop](/ops/loop.md).
* **[E]** No answers on the owner's behalf: the loop keeps taking a
  recommendation that is consistent with earlier decisions as [V] and asks
  the owner otherwise; dzhng's preference checkpoint (the agent answers in
  the owner's name after an opt-in) is not taken over (owner, 2026-12-01).
* Sources: [explore-unknowns](https://github.com/dzhng/skills/blob/main/skills/plan/explore-unknowns/SKILL.md)
  (a „quadrant walk“: known knowns, known unknowns, unknown knowns, unknown
  unknowns, then the map is handed over; „reacting beats imagining“),
  [audit-decisions](https://github.com/dzhng/skills/blob/main/skills/review/audit-decisions/SKILL.md)
  (decisions not in the spec, a verdict and a confidence, least confident
  first, changes no code). The article
  `xrticles.com/article/building-software-factories-with-no-slop` could not
  be loaded from the session [U]; the pilot rests on the two skills.

## A. Map before „Geklärt“

* **[E]** For a `pilot-fog` issue the loop first checks OKF, code and
  tests, then writes one section „Karte“ into the body of the issue, short:
  * **Belegt** – what the code, the tests and OKF already settle, each
    with its source (`file:line`, OKF page, issue);
  * **Zu entscheiden** – the questions only the owner can decide, each
    with 3 to 5 options, the recommendation first (they also go to
    „Offene Fragen“ with `frage-owner`, [Release loop](/ops/loop.md));
  * **Wechselwirkungen und Altzustände** – interactions with other rules
    or features, old states (data, open tabs, running fleets, earlier
    decisions that were replaced).
* **[E]** For a question about the interface the loop shows two concrete
  states the owner can react to: screenshots from Playwright with mock
  data (today's state and the variant), as images in a comment of the
  issue; nothing is loaded from other hosts (owner, 2026-12-01).
* **[V]** The map closes each unknown as one line, decision plus why, so
  that the „Geklärt“ comment and the slices can carry it as given.

## B. Slices by verifiable behaviour

* **[E]** The issue is cut into parts; each part names its visible result,
  its dependencies and the test or the clickable intermediate state at
  which it can be accepted. Interactions between parts get shared
  acceptance cases.
* **[E]** When an assumption tips while building, the loop records the
  finding with its evidence in the issue. A part whose game behaviour,
  stored data or acceptance criteria change goes back to clarification
  (`frage-owner` for that part); independent parts go on.
* **[V]** A subagent's brief ([Briefs for subagents](/ops/subagent-briefs.md))
  holds the slice it builds with its result, dependencies and acceptance.

## C. Audit of the decisions made while building

* **[E]** Before a `pilot-fog` pull request is marked ready, a separate,
  read-only review pass (a subagent that changes no code) compares the
  issue, the diff and the test evidence and lists the decisions the
  specification left open. The pull request gets a section
  „Entscheidungen beim Bauen“ with the consequential ones only: decision,
  reason, evidence and, where needed, the open question; the least certain
  first. Confirmed rules go into OKF with their source. The code review
  with the code-review skill and the CI gates stay as they are.
* **[V]** The owner reviews no pull request (2026-12-01): an open question
  of the audit goes into the issue („Offene Fragen“, `frage-owner`). If it
  changes game behaviour, stored data or acceptance, the pull request waits
  for the answer; otherwise it merges with the decision as [V].
* **[V]** Each entry uses dzhng's verdicts: sound, unsound (then the
  corrected decision to rebuild from, not a patch) or needs-user, with a
  confidence low/medium/high; an empty list on nontrivial work is itself a
  finding.

## Measurement

* **[E]** After the fifth `pilot-fog` feature the loop compares it with the
  five previous features of similar size (owner, 2026-12-01).
* **[V]** Per issue: tokens of the loop for the issue (where visible, else
  „not visible“), questions to the owner after „Geklärt“, review findings,
  red CI runs, pushes after the pull request was first marked ready, and
  the time from „Geklärt“ to merge; recorded with the metrics of #612.

## Worked example: the attack union

How the issue „timing off, an old tab sends a date, the derived arrival
falls into the night protection“ would have run. The facts are from `main`
on 2026-12-01; the questions are examples, not decisions.

### A. Map

**Belegt**
* With timing off, a union order with a date is refused before anything
  else: `planLaunch` in `src/server/game/union.ts:228` fails with
  `UNION_TIMING_OFF_REFUSAL` („Das Timing für Verbandsangriffe ist
  ausgeschaltet. Starte den Verband mit der gewählten Geschwindigkeit.“,
  `src/core/union.ts:133`); #504 also refuses dates an older tab still
  sends.
* An immediate union order (`plan: 'now'`) takes the arrival from the
  leader's speed (`immediateUnionFlight`), and `send` checks the night
  protection on that arrival afterwards
  (`src/server/game/fleet-actions.ts:507`, `nightOrderRefusal`).
* A planned union is checked again at its start
  (`src/server/game/union-start.ts:164`) and reports „not started“.
* The night window is computed in the fixed zone `Europe/Berlin`
  (`src/core/night-protection.ts:7`).

**Wechselwirkungen und Altzustände**
* A player with an old tab gets two refusals in a row: first the timing
  text, then, after sending again without a date, the night protection.
  Two round trips for one wish.
* #560 (version check: an outdated client reloads on 409) would remove the
  old tab before it sends; the old-tab case then shrinks to the time
  until #560 is built.
* #519 decided the night window in the server's time zone (`TZ`), not
  `Europe/Berlin`; not built yet. The night refusal depends on which of
  the two is live.
* Unions planned while timing was on keep their date when timing is
  switched off live (#504 „existing scheduled unions retain their previous
  behavior“).

**Zu entscheiden** (examples)
1. An old tab sends a date while timing is off: a) refuse as today;
   b) treat it as „now“ and say so; c) leave it to the reload of #560.
2. The derived arrival falls into the night: a) refuse at sending as
   today; b) the form already warns before sending and shows the earliest
   allowed arrival; c) both.
3. Both refusals at once: a) one message naming both; b) the order of
   today.

Interface states to react to: screenshot 1, today's old tab with the
arrival field and the refusal; screenshot 2, the form without the field
and a warning „Ankunft fällt in die Nachtruhe“ before sending.

### B. Slices

| Part | Visible result | Depends on | Accepted at |
|---|---|---|---|
| 1 Server: one refusal for timing off plus night | one message, no fleet leaves | – | unit test of `send` with timing off, a date and an arrival at 00:30 |
| 2 Form: warning before sending | the warning and the earliest allowed arrival | the core check shared with the server (#581) | view test and screenshot |
| 3 Old tab | reload instead of a refusal | #560 | E2E: old build id, 409, reload, draft restored |

Shared acceptance cases: timing off, old tab, arrival in the night → no
fleet starts and the player reads one clear message; timing on, a planned
start whose arrival falls into the night → the union does not start and
the leader gets the report.

If, while building part 1, the night window turned out to be computed in
`Europe/Berlin` although #519 says `TZ`, that finding goes into the issue
with `night-protection.ts:7` as evidence, and part 1 goes back to
clarification: its acceptance depends on the zone. Part 3 goes on.

### C. Audit (from the description of #504)

| Decision | Verdict | Confidence | Evidence |
|---|---|---|---|
| Unions planned while timing was on keep their date after it is switched off live | needs-user | low | #504: „Existing scheduled unions retain their previous behavior“; not in the decision of #502 |
| A date still in the draft is discarded silently | sound | medium | #504: „discards a date still in the draft“ |

The first goes into the issue as a question to the owner; the second is
recorded in OKF as [V] with #504 as its source.
