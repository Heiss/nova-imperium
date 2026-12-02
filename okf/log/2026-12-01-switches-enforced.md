---
type: log-entry
date: 2026-12-01T10:30
kind: Decision and code
issues: [579, 597]
---

#579 built with the owner's decisions of 2026-12-01: every switch of a feature is made by one helper, „An“/„Aus“, and the server features and the mission rules carry their switch, so the dispatcher refuses their actions while it is off. Views and Lexicanum pages name their switch or stand on a list of the core or of the features waiting for one, and a test fails for a switch that gates nothing or a view without a switch. The settings that read „Ja“/„Nein“ read „An“/„Aus“ now; the page „Wache stellen und Verbandsangriff“ is hidden while both are off [V] ([A switch for every feature](/ops/feature-switches.md)).

On the owner's answers: the five switches of a rule each block a part of the fleet form, of the research or of the frame while off, the fleet form names the night protection while it is on, achievements, the daily reward and guilds are switched during the round, and a feature that is off keeps everything it had [V] ([A switch for every feature](/ops/feature-switches.md)).

#597 review: a switched-off feature has no side effect of another feature's action either, so the guild events and pushes (an attack on a member) stop with the guilds switch, and a test calls every writer of the event module with guilds off. The German texts that are new or changed and that the live switch forces stay as [V] and are listed in #579 as open questions (old and new text, recommendation: keep the new): the legend „Belohnungen“ (was „Belohnungen für die neue Runde“), the refusals „Bitte beide Belohnungseinstellungen auswählen.“ and „Bitte auswählen, ob Gilden an sind.“ (the setting is a row of the universe settings now, so „für die neue Runde“ would be wrong), the explanations of achievements, daily reward and guilds, which now say what „Aus“ does, and the intro of the table of the universe page, which drops its sentence on settings only a new round sets while there are none. Not forced, so as before: the Lexicanum table and the round archive keep „ja“/„nein“ and „an“/„aus“ for the three switches that were yes or no. The row „Nachtruhe“ of the fleet form is gone again (the night protection blocks the refusal in `send`); the sentences of „Account löschen“ name a led guild also with guilds off for the founder (`me.leadsGuild`, the server dissolves it then too).
