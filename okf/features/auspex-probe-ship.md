---
type: feature
title: Auspex-Sondenschiff (stationary scan ship)
description: Stationary ship that consumes Spähschädel to scan the flights of its range like an Auspex-Phalanx, without a moon; placed on a free position, very slow. Core and server built (#747, parts 1 and 2), client open; an admin switch of the round, off by default.
---

# Auspex-Sondenschiff

Wish of the owner (Peter, 2026-12-04). Status: **core and server built** (#747, parts 1 and 2), the client (Sternenkarte, scan view, Lexicanum) and the attack on a standing ship are open. Every value below marked [U] waits for the owner's answer (O35); nothing is invented.

## Switch of the round [E] (owner, 2026-12-04)

* **[E]** The ship is a **customization the admin can turn off** ([A switch for every feature](/ops/feature-switches.md)): `roundSonarOn`, label „Auspex-Sondenschiff“, **off by default**, in a running universe too (the owner, 2026-12-04: „default ist aus“). Off: the mission is not offered, a launch and the action `sonarScan` are refused, and every ship on its way or standing flies home at once with what it has left, and its owner gets a report. The ship and the research stay in the catalog. The Lexicanum article of the mission is hidden while it is off.
* **[V]** Built as in the log [2026-12-04 Auspex-Sondenschiff, server](/log/2026-12-04-auspex-sonar-server.md): the mission `sonar`, load at the launch, run time in real time, use computed from the hours (no tick), the scan `sonarScan` with `data.watch`.

## Today (checked in the code, 2026-12-04)

* **[E, #53 and #190, code checked 2026-12-04]** The only way to see flights of foreign players is the Auspex-Phalanx
  on a moon ([Moons](/features/moons.md), `src/core/phalanx.ts`,
  `src/server/game/phalanx.ts`): range level² − 1 systems in the own galaxy,
  one scan of one foreign planet costs 5,000 Promethium, shows every flight to
  and from that planet (ships, origin, target, arrival, no cargo), the scanned
  player is not told, moons and own planets cannot be scanned.
* **[E, #53 and #190, code checked 2026-12-04]** Spähschädel (key `probe`, 1,000 Psikristall, speed 100,000,000, fuel
  1, needs Schiffswerft 3, Verbrennungsantrieb 3, Auspex-Lehre 2) fly one-way
  spy missions ([Espionage](/features/espionage-defense.md)). Research `spy`
  is „Auspex-Lehre“.
* **[E, #53 and #190, code checked 2026-12-04]** A free position (no planet, no moon) is a place of its own and the
  target of colonization; a phalanx scan of it is refused (`free`).

## Owner's wish [E] (2026-12-04)

* A new research and a new ship, the **Auspex-Sondenschiff**, as an
  alternative to the Phalanx, for intercepting the fleets of other players.
* It is **stationary**, unlike Spähschädel; it flies **very slowly**.
* To work it **consumes Spähschädel**.
* It may be placed **only on an empty planet** (position without a planet, see
  O35 a) and then scans **the system or its surroundings**.

## Proposal [V] (consistent with the Phalanx; to confirm)

* Reuse `scanFlights` and the scan result of the Phalanx; the new ship adds a
  second *source* of scans (`scanError` gets a source kind), the report shape
  stays the same, the scanned player is not told.
* Needs its own catalog entry (ship, `order` after Spähschädel), research key
  and Lexicanum article; mobile with a very low speed value; stationary means:
  after arrival it stays at the position as a held object, not as a returning
  fleet.
* A deterministic CI test: scanning from a Sondenschiff gives the same flights
  as `scanFlights` for the same target; a planet position, a moon or an own
  planet is refused.

## Answered by the owner [E] (2026-12-04, thread)

* **[E, owner, 2026-12-04]** „Leerer Planet“ = a free position **without a planet** (a).
* **[E, owner, 2026-12-04]** Range as the Phalanx: ±N systems, N = level² − 1 (b).
* **[E, owner, 2026-12-04]** Cost by **operating time** (c): the ship works as long as Spähschädel are aboard; they are used up by the scanning (sent back and forth, they slowly break). While probes are aboard it can scan. The research level **slows the use**. It flies home when the Promethium no longer suffices, so it needs a lot of it. It is **no permanent solution** (that is the moon's job); **no resupply** at the position, for balance.
* **[E, owner, 2026-12-04]** Visible and attackable for players with **Auspex-Kartographie** (`carto`) (d).
* **[E, owner, 2026-12-04]** One per position (g). It shows what happens in the whole scan area (all flights in range), not one chosen planet.
* **[U]** The cost over the duration is still to be settled (below).

## Confirmed by the owner [E] (2026-12-04)

The proposals below, with 50 probe slots and the run time T = 25 + 25 · L hours, are confirmed by the owner: „fair, teuer, aber ein großer Vorteil bei Flottenüberwachung“. Research name, requirements, prices and speed are accepted with them [V→E].

## Proposals (now confirmed)

1. **Research „Auspex-Sondierung“** (key `sonar`): Forschungslabor 5, Auspex-Lehre 6, Auspex-Kartographie 2, Impulsantrieb 5; cost 4,000 / 8,000 / 4,000, factor 2 per level. Level = range level (N = level² − 1) and slows the probe use.
2. **Ship „Auspex-Sondenschiff“**: 10,000 Adamant, 20,000 Psikristall, 10,000 Promethium; needs Schiffswerft 8 and the research level 1; drive Impulsantrieb, speed 250 (a Spähschädel-like cargo of 0; very slow, about a tenth of a Kolonieschiff [to be measured]); fuel as the classic flight; hold: Promethium tank 100,000 and 50 Spähschädel slots, loaded at the start, no refill.
3. **Operation** (revised after the owner's feedback, 2026-12-04: 1 probe per 4 h was too cheap, and a full tank and a full probe store must last equally long): the run time at level L is **T = 25 + 25 · L hours** (L1: 50 h, L5: 150 h, L10: 275 h). A full load of **50 Spähschädel** and the full tank of **100,000 Promethium** are both used up exactly at T: the n-th probe is lost at n · T / 50 hours (whole hours rounded down, deterministic), Promethium is used as 100,000 · hours / T. At L1 that is 1 probe per hour and 2,000 Promethium per hour; at L5 1 probe per 3 hours and 667 Promethium per hour. Six probes cover only 6 h at L1. A scan is free while probes are aboard. When probes or Promethium run out the ship flies home (fuel for the way home reserved in the tank). Cost of one full run at L1: 50,000 Psikristall (probes) plus 100,000 Promethium.
4. **Scan view**: all flights to, from and within range ±N systems (ships, origin, target, arrival, no cargo), as `scanFlights` for every planet in range; the scanned players are not told.
5. **Display**: the ship appears in the Sternenkarte to players with Auspex-Kartographie; it can be attacked there (0 defense), its loss destroys probes and Promethium.

## Battles and their reports [E] wish (owner, 2026-12-05, #775)

The owner: the Sondenschiff shall also **intercept battles and their reports**.
Today it gives guilds extra information on who still has what and how they
act. In **v3** ([v3](/ops/v3.md)) this becomes important, because then wars
can be **leaked to the Herold** through such a report.

Decided [E] (owner, 2026-12-05): a battle whose position lies in the range of a standing
Auspex-Sondenschiff (during its run time) can be read by its owner, with its
battle report. The Herold (v3) is the later consumer; nothing of it is built now.

Built [V] (#775), the proposal of the builder, to be confirmed by the owner:

* What the owner gets: a shortened report „Abgehört“ (type info): the place,
  how many rounds, the result from the attacker's side and how many ships each
  side sent in; no loot, no research and **no names of players**. A report
  that names a player must be recorded for the backfill of #578
  (`src/server/test-helpers.ts`, guard `report-backfill-guard`); naming the
  sides is a follow-up that extends that migration [U].
* A battle on a position inside the range of the scan counts (level² − 1
  systems, same galaxy), also in the system of the ship itself.
* Once per battle and owner. Nobody who fought hears his own battle
  (`src/server/game/sonar-overhear.ts`).
* Behind the switch of the Sondenschiff (off by default); a ship that is spent
  or on its way hears nothing.
* Only battles of the missions that report through `attackReports` (attack,
  moonbreak) are heard; the other battle paths stay as they are [U].

## Sternenkarte [E] (owner, 2026-12-04; built #782)

A ship that stands is visible on the Sternenkarte only to players with the
research **Auspex-Kartographie** (and to its owner): the state carries
`sonarShips` (`src/core/state/sonar.ts`), built in `src/server/game/sonar.ts`,
only id, owner and position, never probes or run time. The free position says
„Auspex-Sondenschiff von <owner>“ in its note. A ship on its way, one that flew
home and any ship while the switch is off are not listed.

Attacking a standing ship [E] (the owner wants it attackable, 0 defense) is not
built yet [U]: an attack aims at a planet today, and its battle, loot, debris and
rebuilding all read the planet. Proposal [V]: a target kind „Position mit
Sondenschiff“ for the attack, a battle of the fleet against the ship alone (no
loot, no debris, the ship and its probes are destroyed or survive by the normal
battle), a report to both sides.

## Open questions

See O35 in [Open points](/open-points.md): the proposals above (research, speed and fuel, tank, operating cost) wait for confirmation.
