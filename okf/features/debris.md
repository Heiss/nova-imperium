---
type: feature
title: Bergungsbarke, Trümmerfelder and the mission „Bergung“
description: Debris fields from destroyed ships after a battle, the ship Bergungsbarke (classic Recycler) and the harvest mission „Bergung“ (issue #45).
---

# Bergungsbarke, Trümmerfelder and „Bergung“

Issue #45, milestone `next release` (owner, 2026-11-13). Classic values from
the owner's list of 2026-11-09 and the wiki (Recycler, Debris Field,
Harvest); the owner confirmed them on 2026-11-13. Built after the model of
places (#119, O11 in [Open points](/open-points.md)), which stores debris as
a place of its own.

* **[E]** Recyclers and debris fields are no longer non-goals (owner,
  2026-11-13).
* **[E]** Ship „Bergungsbarke“ (classic Recycler) with the classic values:
  cost 10,000 Adamant, 6,000 Psikristall, 2,000 Promethium; attack 1,
  shield 10, hull 1,600; cargo 20,000; speed 2,000; fuel 300; always the
  Promethium-Brennkammer (`comb`), no drive switch; requirements
  Orbitale Schiffsschmiede 4, Promethium-Brennkammer 6, Refraktionsfelder 2;
  rapid fire 5 against Spähschädel and Sonnenreliquiar (the general value of
  `rapid()`) (owner, 2026-11-13).
* **[E]** After a battle, 30 % of the Adamant and Psikristall of every
  destroyed ship of both sides (Sonnenreliquiare included) form a
  „Trümmerfeld“ at the position; no Promethium, no defense (owner,
  2026-11-13).
* **[E]** Lost attacker cargo (owner, 2026-11-30, #520, the decisions on
  #505): the cargo of attacking fleets that no longer fits into the
  surviving holds goes into the field at 100 % (Adamant and Psikristall;
  Promethium not). It is a round setting, off in „Klassisch“; off, the
  classic rule of #95 holds and the cargo is lost. The same for the
  Weltenbrecher lost in a Mondbruch: with the setting on their excess cargo
  goes into the field, off it is lost. Only the wreckage of ships counts for
  the moon chance, not the cargo in the field
  ([Monde](/features/moons.md)).
* **[V]** As built (#505, #520): each attacking fleet keeps of the cargo it
  brought what its surviving holds carry, before the loot, in the order of
  `cutLoot`; this holds with the setting on and off. The setting is
  „Verlorene Ladung ins Trümmerfeld“ (`roundCargoDebris`,
  `src/core/cargo-debris.ts`, order 570, its own heading „Trümmerfeld“),
  „An“/„Aus“, off by default and without a value, live like the other
  switches (okf/ops/feature-switches.md). The field keeps the cargo part
  apart from the wreckage (`cargo_m`, `cargo_c`, migration
  `20261130T2330-debris-cargo`); a Bergung takes from both parts in the
  same proportion. The battle report keeps `debris` as the whole new field
  and adds `debrisCargo` with the cargo part, with the line „Davon stammen
  … aus verlorener Ladung; für die Mondchance zählen nur die Wracks.“ A
  fleet that holds hands its excess to the host under #467. In a Mondbruch
  the cargo the fleet still carried after the battle is cut to the ships
  left without the Weltenbrecher; what no longer fits goes into the field
  as cargo with the setting on (`src/features/missions/moonbreak/`).
* **[E]** The loot of a Mondbruch that no longer fits the ships left goes
  into the field too, not lost (owner, 2026-12-01, #520; a change from the
  build). **[V]** With the same setting: on, its Adamant and Psikristall go
  into the field as cargo, Promethium is lost; off, it is lost as under #95.
  The owner's other answers of 2026-12-01 on #520 confirm the build: with
  the setting off the cargo that no longer fits is lost, also in running
  rounds; a Bergung of a mixed field takes from both parts proportionally.
* **[E]** A Trümmerfeld adds up over several battles and stays until it is
  harvested; an empty field disappears (owner, 2026-11-13).
* **[E]** Mission „Bergung“ only with at least one Bergungsbarke in the
  fleet and only to a position with a Trümmerfeld. Unlike the classic rule,
  the cargo of **all** ships of the fleet counts (owner, 2026-11-13). Both
  resources are taken evenly until the smaller one is used up, then the rest
  of the other (classic). Debris is not protected; the first fleet to arrive
  takes it, a later one gets what is left.
* **[E]** A fleet that finds no Trümmerfeld any more flies back empty, and
  its player gets a report (owner, 2026-11-13).
* **[E]** Sternenkarte: a debris symbol at the position, visible to every
  player, with the tooltip „Trümmerfeld: x Adamant, y Psikristall“, and a
  button „Bergung“ like the button of the Verlegung (owner, 2026-11-13).
* **[E]** Texts (owner, 2026-11-13, proposal A):
  * harvest report: „Deine Bergungsbarken haben x Adamant und y Psikristall
    geborgen.“
  * battle report: „Es entstand ein Trümmerfeld mit x Adamant und y
    Psikristall.“
  * empty field: „An der Position war kein Trümmerfeld mehr.“
* **[E]** Names in the grimdark style of #127: ship „Bergungsbarke“,
  mission „Bergung“, field „Trümmerfeld“ (owner, 2026-11-13).
* **[E]** Decided while building (owner, 2026-11-14, issue #45, comment
  „Geklärt, Nachtrag“):
  * the Weltenbrecher has the classic rapid fire 250 against the
    Bergungsbarke (#60 D4);
  * a Bergung fleet takes no load at the start (`cargo: false`); its cargo
    stays free for the debris;
  * the sentence of the battle report names only the debris of this
    battle, not the whole field;
  * a new round deletes all Trümmerfelder;
  * „Trümmerfeld“ replaces „Wrackfeld“ of the naming table of #94;
    „Recycler“ and „Abbauen“ are forbidden in display texts (see
    [Grimdark naming](/features/naming.md));
  * the reference test of #116 gets the debris rule in its frozen
    reference and compares everything bit for bit again, debris included.
* **[V]** The abbreviation, the short and the long text of the Bergungsbarke
  and its art are proposed in the pull request and confirmed by the owner.
* **[U]** Existing battles leave no debris afterwards (no retroactive
  fields).

# Built (#45)

Stacked on the missions as strategies (#116, [Design patterns](/architecture/patterns.md),
section 4) and the places (#119).

* Ship: `src/features/recycler/` (key `recycler`, `order` 35, after the
  Kolonistenarche); `unit` 10,000 / 6,000 / 2,000, `combat` attack 1,
  shield 10 (hull 1,600 from the cost), `mobile` cargo 20,000, speed 2,000,
  fuel 300, `comb` without `drives`; `req` Orbitale Schiffsschmiede 4,
  Promethium-Brennkammer 6, Refraktionsfelder 2. No `rf`: 5 against the easy
  targets comes from `rapidFire`. The Weltenbrecher gets 250 against it
  **[E]** (classic; owner, 2026-11-14, #60 D4: a rapid fire value is added
  when both units exist).
* Debris step: `src/core/debris.ts` (`DEBRIS_SHARE` 0.3, `debrisOf(sides)`
  over the losses of both sides, ships only, by `wreck()` of
  `src/core/components/unit.ts`; `isEmpty`). The attack adds it at the
  position after the battle (`ctx.debris.add`, the field adds up) and
  writes it into both battle reports as `debris`, the debris of this
  battle only **[E]** (owner, 2026-11-14); the client shows the sentence
  only when the battle left debris.
* Store: the repository `debris` (`src/server/db/repos/debris.ts`) on the
  table of migration 15: `get`, `all`, `add` (upsert that adds), `save`,
  `delete`, `deleteAll`. Migration 16 rebuilds `fleets` and `fleet_ships`
  for `harvest` in the CHECK of `fleets.mission` (see
  [SQLite storage](/data/sqlite.md)). A new round clears the fields **[E]**
  (owner, 2026-11-14).
* Mission `src/features/missions/harvest/`: `order` 60, the new target kind
  `debris`, no cargo of its own (`cargo: false`, **[E]** owner, 2026-11-14),
  returns, not silent (it had the field `visible`, false, until #228 removed it);
  `canSend` needs a `recycler` (`noRecycler`). The target kind `debris`
  (`src/core/missions.ts`) checks only that a field lies at the position
  (`noDebris`), whatever planet is there; the fleet flies to the place
  `d<g>_<s>_<p>`. The dispatcher sends a fleet whose field is gone back
  with „Flotte kehrt um“ and the decided text; `onArrive` takes
  `harvest(field, free)` with the free cargo of every ship, saves the rest
  or deletes the empty field, reports and flies home with the debris.
* Sternenkarte: the state carries every field (`debris`) for every player;
  `src/client/logic/debris.ts` gives the symbol (`/icons/debris.svg`, alt
  and title the tooltip), the button „Bergung“ beside the other actions,
  also at an own planet and a free position, and the battle report
  sentence. The fleet form shows the tooltip beside the target, or „kein
  Trümmerfeld“.
* **[V]** Proposals of the pull request, for the owner to confirm:
  * abbreviation `BG`; short text „Birgt Adamant und Psikristall aus
    Trümmerfeldern.“; long text „Die Bergungsbarke zerlegt die Wracks
    vergangener Schlachten. / So funktioniert es: Aus den zerstörten
    Schiffen einer Schlacht wird ein Trümmerfeld. Zur Bergung braucht die
    Flotte eine Bergungsbarke, dann zählt der Laderaum aller ihrer Schiffe.
    Sie fliegt mit der Promethium-Brennkammer; nur der Weltenbrecher hat
    Schnellfeuer gegen sie.“;
  * art: the Recycler of the interface v2 icon set
    (`docs/design/interface-v2/icons/ships/recycler.svg`), renamed in
    `<title>` and `aria-label`; the debris symbol `icons/debris.svg` is new
    (fragments of Adamant and Psikristall in the frame of the resource
    icons);
  * the messages „An dieser Position gibt es kein Trümmerfeld.“ and „Du
    brauchst eine Bergungsbarke.“ (like „keinen Planeten“ and the
    Kolonistenarche), the report title „Bergung erreicht [g:s:p]“ (like
    „Transport erreicht“), „kein Trümmerfeld“ beside the target of the
    fleet form;
  * the key `recycler` and the place in the Schiffsschmiede after the
    Kolonistenarche (`order` 35; the Bergung `order` 60).
* Tests: `src/core/debris.test.ts`, `src/core/battle.test.ts`,
  `catalog.test.ts`, `missions.test.ts`, the contract tests of the
  components and missions, `src/features/missions/harvest/harvest.test.ts`,
  `attack.test.ts`, `src/server/db/repos/debris.test.ts`,
  `upgrades/migration-16.test.ts`, `src/server/game/fleet.test.ts`,
  `admin.test.ts`, `src/client/logic/debris.test.ts`,
  `src/client/views/galaxy.test.ts`; `missions-reference.test.ts` has the
  debris rule in its frozen reference (written there on its own, not taken
  from `src/core/debris.ts`) and compares every table and report bit for
  bit, debris rows and the field `debris` included (owner, 2026-11-14); it
  fails when the share changes from 0.3 to 0.31; `src/test/naming.ts`
  forbids „Recycler“ and „Abbauen“ in display texts; E2E „a battle
  leaves a Trümmerfeld that every player sees; a Bergung takes it home“,
  the phone test of the Sternenkarte and axe on the Sternenkarte and the
  fleet form.

# Out of scope

* Moons and the moon chance (#53), Pathfinder.
* **[E]** Debris of expeditions is
  decided with #93: their battles leave a Trümmerfeld at the expedition
  position (after the last planet position), and the mission Bergung may
  harvest it like any field (owner, 2026-11-16,
  [Expeditions](/features/expeditions.md)).
