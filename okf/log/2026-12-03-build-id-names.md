---
type: log-entry
date: 2026-12-03T23:45
kind: Code
issues: [482, 560]
---

#482 D1 (owner, 2026-12-03: the build id is the suffix of the file names, served as immutable): the scripts of a build are named `app.<id>.js` and `assets/<Name>.<id>.js`, with the 16 hex digits of the build id of #560; `vite.config.ts` renames them after the hash is made and writes the name of the entry into `index.html`. The server (`cachedStatic`) sends such a script with `Cache-Control: public, max-age=31536000, immutable`, and every other file found (the page, `style.css`, the fonts, the worker of Web Push) with `no-cache` and an ETag of its bytes, and answers 304 to a request that has it. The sizes of `budgets.json` are kept by the name without the id: the id is in each lazy chunk too (it names the entry), which makes `assets/LevelOverview.js` 710 bytes gzip against a budget of 688 and `assets/LexicanumPanel.js` 812 against 795: the budget check of the bundle stays red until the owner raises these two lines. E2E: `e2e/build-names.spec.ts` (names, headers, 304, and a page of an older build that loads again once). `style.css`, the fonts and the worker keep their names (D4, the service worker, is not part of this).
