---
type: log-entry
date: 2026-12-03T22:00
kind: Code
issues: [480]
---

#480 D3 (owner, 2026-11-28: „a read never writes“): `GET /api/state` no longer stores the progress of the achievements or the day of the streak. The progress shown is the higher of the stored and the present values, the streak counts today as `recordDay` would, both only worked out. The progress is written by every action of the player at its start, by a claim, and before a battle or a missile lowers the main planet the clock keeps its values in memory (`keepPeak` in `fight.ts` and the missile impact; nothing is written, a read shows them, the next action or claim of the player stores them, a restart in between loses them [V]); the day of the streak by a login (`startSession`), an action and a claim. A look no longer opens a write transaction: the budget of the state falls from 7 to 5 prepared statements and from 1,095 to 1,094 executed ones (`budgets.json`). Over a sequence of looks, actions, ticks and days the old rule (written in the test as a model) and the new one show the same progress and streak (`src/server/game/state-read-only.test.ts`); a peak no look had seen is kept now, and days on which the player only looks do not count in the stored streak [V]. The frozen comparison of the missions is unchanged ([Update of the daily reward](/features/admin.md)).
