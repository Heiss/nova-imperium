---
type: log-entry
date: 2026-12-01T01:10
kind: Feature
issues: [549]
---

Error reports to GitHub (#549, owner, 2026-11-30 and 2026-12-01): once the owner has created the GitHub App and the operator has set its client ID and secret, an admin connects it in the tab „Fehler“. The server then reports technical errors without anything of a person to the issues of the game, one issue per kind of error, at most one comment an hour and at most 20 new kinds a day, each with the anonymous mark of its instance, by hand or with the switch „Fehler automatisch an GitHub melden“. The token is stored sealed and never shown (see [Error log](/features/error-log.md)).
