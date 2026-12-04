---
type: log-entry
date: 2026-12-03T15:00
kind: Code
issues: [480, 555]
---

The repository methods that load many rows read each child table once and group the rows in code (#480, D2): `planets.all()` (buildings, units, shipyard queue and production shares: four queries instead of four per planet) and `players.all()` (research: one query instead of one per player). The rows come in the order of the targeted queries, so the result is the same; a test compares `all()` with a read of each. `planets.places()` is a light read of id, kind, name, coordinates, temperature and owner for the galaxy and the protected owners of a shown system. A single planet or player keeps its targeted queries. In the budget of a state build (#555) the statements run fall from 1095 to 299 (no shown system), 1913 to 378 (shown system) and 2205 to 651 (heavier universe); prepares and settles are unchanged.
