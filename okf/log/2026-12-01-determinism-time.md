---
type: log-entry
date: 2026-12-01T04:00
kind: Code
issues: [556, 377, 571]
---

#556, part A (time and order of the server; parts 1, 2, 3, 7). [E] (owner, 2026-12-01): at the same second a return runs before the end of a holding before an arrival, then the earlier start, then a sequence number; a planned union start after the fleets of that second (fits #377). [E] (owner, 2026-12-01, PR #571): the sequence number is a column of its own, not the rowid (VACUUM may renumber it); an event due again unchanged is logged, passed over, kept, and the admin gets an alarm. [V] Column `fleets.seq` with the trigger `fleets_seq` (migration `20261201T0600-fleet-seq`); the alarm is one entry of the error log per event and server process. An action reads the clock once (`atOneTime`), the daily state too. A tick reads the earliest due event again after each one, so a return an arrival starts runs in the same tick when it is due. The count of a tick is the events that ran. See `okf/architecture/system.md`.
