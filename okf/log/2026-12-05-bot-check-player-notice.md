---
type: log-entry
date: 2026-12-05T13:35
kind: Code
issues: [181]
---

#181, the rest of D5 (owner, 2026-11-30: the player sees when the check is on for them; text chosen by the owner on 2026-12-05): switching the check on from „Aus“ sends the player one report „Hinweis der Spielleitung: Für dein Konto ist die Prüfung auf automatisiertes Spielen eingeschaltet. Mehr dazu steht unter „Fair spielen“ im Lexicanum.“ (push kind „Servernachrichten“); not between the stages and not when it ends. The rule page „Fair spielen“ says so in one sentence [V]. [Bot check](/features/bot-check.md) no longer says „the player cannot tell“. Tests: `src/server/http/bot-check.test.ts` (one report per switch-on from „Aus“, none between stages), `bot-brake.test.ts` (the brake reports are told apart by their text).
