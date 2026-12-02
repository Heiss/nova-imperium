---
type: Architecture
title: Determinism of the rules
description: '#556 - the rules give the same result on every run and every engine: units in the order of the game, affordability with whole stocks, a frozen table of powers, lists with ORDER BY.'
tags: [architecture, determinism, battle, economy, core]
status: draft
---

# Why

A review of 2026-12-01 (#556) found rules whose result depended on the order
an object was built in, on the last bit of `Math.pow` of the engine, or on
the order SQLite happened to return rows in. The time and the order of the
server (parts 1, 2, 3, 7) are in [System architecture](/architecture/system.md).

# Decisions

* **[E]** Affordability is checked with floored stocks (`Math.floor`), as the
  resource bar shows them (#556, 5; owner, 2026-12-01).
* **[E]** The powers of the rules are a fixed table or an exact calculation,
  plus an equivalence test (#556, 6; owner, 2026-12-01).

# Built

* **[V]** Units in a battle are built in the order of the game (the catalog
  order, `inGameOrder` of `core/catalog.ts`), whatever order the object of
  the side has (#556, 4). The frozen reference tests of the battle (#114 and
  the original rules) take their sides in that order too.
* **[V]** The raiders of an expedition draw one random number per ship type
  by the name of the type (`raidFleet`, `core/expedition.ts`), not in the
  catalog order: `core/expedition.ts` cannot import the catalog without a
  cycle of the modules. The ships of a fleet and the units of a planet are
  read `ORDER BY` their key.
* **[V]** `afford` and `maxAfford` (`core/economy.ts`) count the stocks in
  whole units: 99.9 does not pay 100.
* **[V]** The table, not the exact calculation: `core/power-table.ts` holds
  the powers 0 to 100 of 1.1, 1.5, 1.6, 1.8 and 2, written by
  `scripts/power-table.ts` from `Math.pow` of the server's Node (the one of
  `.node-version`), so every value is the one the server used before. V8
  itself changed `Math.pow` between Node 22 and 24 (1.1⁴ is
  1.4641000000000006 on 22 and 1.4641000000000004 on 24), so the table must
  come from the server's version: the CI runs the check on that Node, and a
  table written on another one fails it.
  `power()` (`core/power.ts`) reads it and goes on by repeated
  multiplication above it and for any other base. Repeated multiplication
  alone would have changed production values in the last bit from level 6
  on. Used by the costs of a level (`lvlCost`), the store (`capOf`) and the
  growth of production (`growth`). The equivalence test holds the table
  equal to `Math.pow` of the server and shows that a `Math.pow` that differs
  in the last bit no longer changes a cost, a store or a production; the
  browser runs the same module, so server and client agree by construction.
* **[V]** The guild lists (`guilds.all()`, `guilds.players()`) are read
  `ORDER BY rowid`: the tables have no time column, and the rowid is the
  order the rows were written in.
* **[V]** The other `Math.pow` of the rules stay, as #556 names only the
  three above: the Fusionskraftwerk (a base that depends on the
  Energietechnik), flight and survey (broken exponents), the energy
  threshold of an entry and the Nanitenfabrik (2 to a whole power, exact on
  every engine).
