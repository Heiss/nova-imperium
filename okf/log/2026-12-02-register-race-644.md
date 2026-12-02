---
type: log-entry
date: 2026-12-02T22:00
kind: Fix
issues: [644]
---

#644: root cause of the flake in `e2e/round-archive.spec.ts` („No /api/state named …“): `registerByMail` filled the form of a page that was open already. The link of the invitation then only changes the hash, the registration form comes after the check of the token (`watchLinks` in `boot.ts`), and the login form that is still there has the same fields; the toast „Konto erstellt“ of the earlier registration let the wait pass, so the player never existed (the log: 12 states in 45 s, each 200 and none naming him). [V] The helper waits for the form of the registration and for the login form after it; `e2e/register-twice.spec.ts` slows the check of the invitation by 1.5 s and failed before the fix („No player named“).
