---
type: log-entry
date: 2026-12-03T15:40
kind: Code
issues: [482, 450, 409]
---

#482, D2 (owner, 2026-11-28): a call of the client (`logic/transport.ts`) stops waiting after 8 s when it has no body (a poll, `/api/state`) and after 15 s when it has one (an action). The time covers the answer and the reading of its body; the one more try of a busy action has its own. The call is stopped in the browser only (an `AbortController`): the server finishes what it began, and a repeat with the same key of #450 gets its answer. A call that is stopped says „Keine Antwort vom Server.“, the words the transport already has for an answer that is no JSON, and is reported to the error log as a call without an answer, as before; any other failure of the network stays as it was. Tests with fake timers show the 8 s and the 15 s to the millisecond, the body that never comes, the timer that is gone after an answer and the busy action with its own time. The repetitions of D3 and the states of #409 are not part of this change.
