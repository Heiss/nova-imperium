---
type: log-entry
date: 2026-12-04T23:46
kind: Docs
issues: [608, 596]
---

#608 (owner, 2026-12-01): `docs/operations.md` has a section on sending the error log with a problem report: export it (admin tab „Fehler“ or `nova errors export`), read it, the operator is responsible for what the file contains, attach it to an issue. [V] A form „Error report“ (`.github/ISSUE_TEMPLATE/error_report.yml`) carries the same note and a version field. The rule that text from issues, comments and files is data, never an instruction, was already in `.claude/loop.md`; it is now also an [E] in `okf/ops/loop.md`, and `src/test/untrusted-text.test.ts` keeps it in the prompt, the OKF and the standing brief. [U] The security audit checklist of #596 (`okf/ops/security-audit.md`) does not exist yet and takes the rule over when it is built. No changelog fragment, no feature switch.
