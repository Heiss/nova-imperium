---
type: log-entry
date: 2026-12-01T12:45
kind: Code
issues: [581, 64]
---

Part 4 of the limits as constants (#581): the texts of a busy queue (building, the Schiffsschmiede, the Scholarium, research) are one table in `src/core/queue-texts.ts`, a refusal as a sentence and a note as a short line; the refusals of the server and of the demolition dialog and the notes of the lists take them from there, and a test keeps every table equal to it. The list of requirements now says „Scholarium forscht gerade“ without the article, as the list of buildings (owner, 2026-12-01; it said „Das Scholarium forscht gerade“ since #64).
