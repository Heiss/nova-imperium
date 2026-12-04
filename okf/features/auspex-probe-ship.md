---
type: feature
title: Auspex-Sondenschiff (stationary scan ship)
description: Proposed stationary ship that consumes Spähschädel to scan a system's fleet movements like an Auspex-Phalanx, without a moon; placed on an empty position, very slow. Design proposal, not built; the parameters are open points (O35).
---

# Auspex-Sondenschiff

Wish of the owner (Peter, 2026-12-04). Status: **proposal, not built**. Every
value below marked [U] waits for the owner's answer (O35); nothing is invented.

## Today (checked in the code, 2026-12-04)

* **[E]** The only way to see flights of foreign players is the Auspex-Phalanx
  on a moon ([Moons](/features/moons.md), `src/core/phalanx.ts`,
  `src/server/game/phalanx.ts`): range level² − 1 systems in the own galaxy,
  one scan of one foreign planet costs 5,000 Promethium, shows every flight to
  and from that planet (ships, origin, target, arrival, no cargo), the scanned
  player is not told, moons and own planets cannot be scanned.
* **[E]** Spähschädel (key `probe`, 1,000 Psikristall, speed 100,000,000, fuel
  1, needs Schiffswerft 3, Verbrennungsantrieb 3, Auspex-Lehre 2) fly one-way
  spy missions ([Espionage](/features/espionage-defense.md)). Research `spy`
  is „Auspex-Lehre“.
* **[E]** A free position (no planet, no moon) is a place of its own and the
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

## Open questions

See O35 in [Open points](/open-points.md): a empty position, b range, c probe
consumption, d destructibility, e research and cost, f speed, g one per
position and per player.
