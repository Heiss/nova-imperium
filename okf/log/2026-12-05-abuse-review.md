---
type: log-entry
date: 2026-12-05T10:45
kind: Decision and code
issues: [778]
---

Owner, 2026-12-05: every feature is checked for abuse potential before it goes in, alone and in combination with other features (example: hiding fleets and resources by sending them far away); existing features are audited retroactively. [E] The rule is in `AGENTS.md`, `.claude/memory.md`, `.claude/loop.md` and [Abuse review](/ops/abuse-review.md). [V] The feature form and a new pull request template ask for it; every page of `okf/features/` gets a section „Abuse potential“; `pnpm lint:abuse` (`scripts/abuse-review.ts`) is a ratchet: the 52 pages without it stand in `ratchets/abuse-review.txt` and may only be removed, a new page without it fails. #778 tracks the retroactive audit.
