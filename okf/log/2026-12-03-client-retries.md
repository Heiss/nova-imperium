---
type: log-entry
date: 2026-12-03T19:50
kind: Code
issues: [482, 450, 425, 428]
---

#482, D3, client side (owner, 2026-11-28; the words of the retry are open, Q36): a call with a body that got no answer at all (stopped by its time of 15 s) is sent again with the same key of #450, up to three times, after 2, 5 and 10 s, each try under its own time (`RESEND_AFTER_MS` in `src/client/logic/transport.ts`). An answer of any kind, a refusal, an answer that is no JSON and a failure of the network (`fetch` rejects) are not sent again, and nothing is sent while the browser is offline (`navigator.onLine`, the dependency `reachable`; clicks are not kept for later, O27): there is no other signal of an unreachable server in the client yet, so this is the one [V]. A poll is not sent again. The call stays one promise, so the buttons stay locked by the locks of #425 and #428 until the last try ends; after it the existing „Keine Antwort vom Server.“ is shown. No text is added; the dependency `resending(attempt, of)` is the place for one when the owner decides Q36. Each failed try is still reported to the error log. The unit tests (fake timers) cover the timeline 0/17/37/62 s, the key, the stop on an answer, on a refusal, on a failure of the network and offline, and a poll; `e2e/action-resend.spec.ts` drops the answer of an order of three satellites (the server runs it) and finds three, not six, after the second try with the same key. The E2E takes about 3 s with the fake clock of Playwright.
