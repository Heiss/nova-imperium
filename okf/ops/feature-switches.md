---
type: Policy
title: A switch for every feature
description: Every feature outside the core gets an on/off switch per round, so a round can be played with the classic rules alone or with new features; classic and comfort features included.
tags: [admin, round-settings, classic, presets]
status: draft
generated: { by: claude-code/web, at: 2026-11-27T16:00:00Z }
---

# Decisions

The owner, 2026-11-27 (259b, 260a, 261a, 262b, 263a): „für jedes Feature
was wir bauen, auch einen an und aus Schalter … Sodass man ein klassisches
… haben kann oder eben neue Features aktivieren kann.“

* **[E]** Every feature gets an on/off switch per round. This holds for new
  features, for classic features (259b) and for comfort and interface
  features, such as the Lexicanum, push or the achievements (262b).
* **[E]** Always on, without a switch, is the core of the scope in
  [Overview](/overview.md) (263a):
  * planets, resources, buildings, research, shipyard, defense;
  * galaxy, attacks, espionage, transports, colonization;
  * sign-in, account and admin.
* **[E]** The default of a new switch (261a):
  * Running universes get „An“. The update adds the feature and changes
    nothing else.
  * In „Neue Runde“ the chosen preset applies (#441). The preset
    „Klassisch“ sets the switch of every feature that is not classic to
    „Aus“.
* **[E]** Existing features without a switch get one later through one
  collection issue (260a). The assistant lists them for the owner to
  confirm, together with the marks „klassisch“ or „neu“ of #441.

# Proposals

* **[V]** A switch is a round setting like `roundMarketOn`:
  * it is a `live` row, shown in „Neue Runde“ and „Universum“;
  * it is audited like every settings save;
  * it carries its mark „klassisch“ or „neu“ (#441).
* **[V]** While a switch is off:
  * the feature is not offered: its views, menu entries and Lexicanum
    pages are hidden, as #404 does for the marketplace;
  * the server refuses its actions.
* **[V]** What happens to running state when the admin switches a feature
  off during a round is decided per feature and stated in its issue.
  Examples: running holds turn home (#440, 240a); the Börse cancels open
  orders and lets closed contracts run to their end (#386, 251).
* **[V]** Every issue of a feature names its switch, the label of the
  switch, its mark „klassisch“ or „neu“, and what switching it off during
  a round does.
* **[V]** A feature that needs another feature, such as an interception
  that needs the Auspex-Phalanx on a moon, is not offered while the other
  one is off.

# Enforced (#579)

* **[E]** (owner, 2026-12-01, review of the code) A field `switch` on every
  server feature, and on the mission rules, whose actions are not core;
  the dispatcher refuses its actions while the switch is off. A test over
  every switch of the round settings: each gates at least one action or
  view („switch X gates no action and no view“).
* **[E]** One helper `switchSetting` gives the entry of the registry and
  its `isOn(round)`; every switch uses it, „An“/„Aus“.
* **[E]** Every non-core view and Lexicanum page is bound to a switch or
  stands on a core list („view X: no switch (feature-switches.md)“).
* **[V]** As built:
  * `switchSetting` (`src/core/live-switch.ts`): live, 0/1, „An“/„Aus“,
    marked `onOff`, „An“ by default unless the switch says otherwise. The
    switches of holds, unions, union timing, marketplace, chat window,
    night protection, the stay of expeditions by the speed and the colony
    research use it; the four that read „Ja“/„Nein“ read „An“/„Aus“ now
    (the explanations say „An:“/„Aus:“). The stored values stay 0 and 1,
    so no migration is needed. The three switches of the registry
    (achievements, daily reward, guilds) stay switches of a new round.
  * `switchOn(round, name)` and `anySwitchOn` (`src/core/round.ts`) read
    any switch; a name that is no switch throws, so a wrong binding stops
    the start.
  * `ServerFeature.switch`: `{ name, off, actions? }` or a list; one
    switch for all actions also empties the state of the feature (#374).
    Guilds (3 modules), achievements and the daily reward (one switch
    each), the trade of the marketplace, the actions of the holds and the
    invitation to a union are gated; their hand checks are gone. The plan
    and the joining of a union inside a send keep theirs: parts of the
    core action `send`.
  * The mission rules carry `switch` (`{ name, off, isOn }`, exported as
    `switch`) instead of `offered`: Wache stellen.
  * `ClientView.switch` and the `switch` of a Lexicanum page (which replaces
    its `offered`): offered while one of the switches is on; a view with
    `switch` and `offered` stops the
    start. Marketplace, guilds and rewards (view and page), and the page
    „Wache stellen und Verbandsangriff“ (holds or unions).
  * A switch that gates no action and no view says in its setting which
    rule it switches (`rule`): night protection, the stay by the speed,
    the colony research, the union timing, the chat window. This is the
    proposal (a) of the open question on #579.
  * The lists (`src/core/core-features.ts`): the core views and pages
    (263a) and the views and pages of features without a switch yet
    (260a: friends, highscore, Lexicanum, news; the pages of moons, jump
    gates, missiles, survey, expeditions, vacation, vision, highscore,
    Endzeit).
  * `src/test/feature-switches.test.ts`: every switch gates something or
    names its rule, never both; every switch is of `switchSetting` or of
    the registry; every view and page is bound or listed, and the lists
    name existing views and pages once.
