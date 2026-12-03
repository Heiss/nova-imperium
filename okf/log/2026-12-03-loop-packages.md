---
type: log-entry
date: 2026-12-03T19:00
kind: Code
issues: [697]
---

#697, second and third round of „Geklärt“ (owner, 2026-12-03): `pnpm loop:queue` names at most three work packages instead of a full list: the own pull requests that need work first (at most four own open; with four no new package), then new packages by stage, bundled by domain label only (at most four issues, children of the same parent first; a parent only when all its children are closed, as its own last package; children inherit the priority; what was started comes first), and Renovate as packages (a red security update on stage 1, the ordinary updates in one package on the last stage). Each package gets a context pack `.loop/context/<package>.md` (gitignored): the „Geklärt“ comments and the acceptance criteria, the OKF paths, the named files with the ratchet and budget lines, and for a pull request its diff, review threads, red job and conflict; its size is estimated and warned about above about 3,000 tokens. `--json` is terse. The code is split into `loop-queue.ts`, `loop-model.ts`, `loop-packages.ts`, `loop-context.ts` and `loop-github.ts`; the subagent report is limited ([Briefs for subagents](/ops/subagent-briefs.md)). The domain pages of the pack, the literal reading „existing pull requests before stage 1“ and the choice that a pull request that only waits is no package are proposals [V]; the format of the review threads is that of `pulls/{n}/ccr/review_threads`.
