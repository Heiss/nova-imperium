---
type: log-entry
date: 2026-12-02T08:51
kind: Fix
issues: [648, 599, 601]
---

`render()` (`src/client/render.ts`) put the focus back on the element it had before the render with `focus()`, and `focus()` scrolls the page to the element. A fresh render replaces the nodes, so a render that landed late — the answer of the state request after a change of planet, held on a slow server — scrolled the page from its top to the button of the old view, `html.scrolled` came back and `header .logo` stayed hidden (#648; `e2e/sticky-header.spec.ts`, „a header of two lines …“, failed in the CI of #599 and #601, the test waits for the select but not for the render). Reproduced by holding the answer of `/api/state` until after `scrollTo(0, 0)`: `scrollY` 2518 instead of 0, 3 of 3. The focus now goes back with `{ preventScroll: true }`; the new test `a late render of the planet choice does not scroll the page away from its top` holds the answer, scrolls up, lets the render land and reads `scrollY`, the class and the logo. `views/vacation-lock.ts` puts the focus back the same way; it is not changed here.
