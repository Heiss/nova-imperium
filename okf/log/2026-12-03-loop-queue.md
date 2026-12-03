---
type: log-entry
date: 2026-12-03T17:00
kind: Code
issues: [697]
---

#697 (owner, 2026-12-03: „you plan with me, the loop gets the order of the issues from a script, and what does not fit goes into the script“): `pnpm loop:queue` (`scripts/loop-queue.ts`, `--json` for the loop) gives the order of the work from the labels, the native „blocked by“ and the „Geklärt“ dates, by the GitHub REST API only. A pure core with fixtures and tests (`src/test/loop-queue.test.ts`, red against a stub first): stage 0 release housekeeping (the tag, the missing retrospectives), stage 1 a red nightly run, a red security update, `blocks-ci` and security bugs, stage 2 `prio:hoch`, stage 3 `ready` with „Geklärt“ oldest first, stage 4 `prio:niedrig` and the Renovate updates; what is not buildable with the reason; bundles by domain; the pull request queue with the limits; the Renovate actions; open owner questions; stale items; the idle work. `.claude/loop.md` went from 338 to 278 lines: every rule that decides what comes next is in the script, the prose keeps how to build, test, review, merge and ask ([Release loop](/ops/loop.md)). The order of the stages is a proposal [V]; so is that stage 1 starts without „Geklärt“.
