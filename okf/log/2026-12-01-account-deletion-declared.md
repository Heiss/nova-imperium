---
type: log-entry
date: 2026-12-01T08:30
kind: Decision and code
issues: [578, 541]
---

#578 built with the owner's decisions of 2026-12-01: every report that names a player stores the ids of the players it names, and the deletion of an account finds the reports of others only by them, never by a title or a name; every table declares in its module what the deletion of an account does to it, and a test over the whole schema fails for a table that still holds a row of the deleted account. Found on the way: the missile report and a spy report that shows the fleets holding at the target named players without a way to find them. Fleets of others turn home by the rule of the core; reports stored before get their participants once from the titles the deletion matched until now [V]. Stacked on the admin deletion of #541 ([Repositories and the round reset](/architecture/patterns/15-repositories-and-round-reset.md)).
