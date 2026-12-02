---
type: log-entry
date: 2026-12-02T01:00
kind: Fix
issues: [623]
---

A link in a guild profile now has `rel="nofollow noopener noreferrer ugc"`, opens in a new tab and shows „↗“ (owner decision of 2026-12-01: links stay allowed, #623); the markdown moved to `profile-markdown.ts`. The places that write HTML into the page are an exact list in `html-sinks.json` (11 files, each with a reason): `src/test/html-sinks.test.ts` finds every `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `createContextualFragment`, `document.write` and `{@html}` and fails on a new or a gone one, and ESLint refuses them elsewhere; no string view is left (`VIEWS` is empty), the test keeps it so. One text written unescaped, the refusal in the arrival line of a joining fleet, is escaped (not exploitable: fixed German texts). The policy has `report-uri /api/csp-report`; the route takes the reports of the browser (type `application/csp-report`, no session, no origin check, 10 a minute and 200 a day per address) into the error log as anonymous entries of the action `csp`, with the address cut to its path and the texts scrubbed. See [Security measures](/security/review.md).
