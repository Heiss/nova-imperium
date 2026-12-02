---
type: log-entry
date: 2026-12-02T09:00
kind: Decision
issues: [641, 637, 633]
---

#641 (found by the builder of #637): since #633 `src/server/private-files.ts` set `process.umask(0o077)` when imported, and `process.umask()` throws in a worker thread, so Stryker's Vitest runner could not start and the nightly mutation run was stopped. The umask is now set only `if (isMainThread)`; the import stays the first of `main.ts` and `cli.ts`, so the umask is still set before any other module loads, and the migration worker has it from the main thread (the umask belongs to the process). The alternative, a call in the entry points, would have given up that order. `src/server/private-files.worker.test.ts` imports `private-files.ts` and `server.ts` in a worker; `private-files.test.ts` keeps checking the real processes ([Security gates](/ops/testing/security-gates.md)).
