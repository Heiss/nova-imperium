---
type: log-entry
date: 2026-12-01T06:30
kind: Decision and code
issues: [549, 561]
---

#549, the owner's answers on PR #561 (2026-12-01): an admin of any instance connects the GitHub App with the device flow, by its client ID only; the client secret is gone. [V] The panel shows the code to type on github.com and asks the server at GitHub's pace until it is typed; the token is sealed with a random key the server makes in its data folder (`github-token.key`). Duplicates are found by the fingerprint without the label; the instances set no label, the workflow „Error report label“ sets `fehlerbericht` on a new report. One button „Jetzt an GitHub melden“ for all new kinds. The block list of instance marks is `okf/ops/blocked-instances.md`, read by the loop. `NOVA_GITHUB_API_URL` and `NOVA_GITHUB_WEB_URL` point the E2E test at a fake GitHub. [U] Whether the App still needs a callback URL with the device flow, and whether GitHub renews a user token without the secret. See `okf/features/error-log.md`.
