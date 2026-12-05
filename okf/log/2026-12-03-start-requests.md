---
type: log-entry
date: 2026-12-03T23:50
kind: Code
issues: [482]
---

#482 D5 (owner, 2026-11-28: the policy, the state and the news are requested at the same time): the start of the page (`boot` in `src/client/boot.ts`) asks for `/api/state` and `/api/news` together with `/api/account/policy`, where it asked for the policy, then the state, then the news (`loadNews` after the state was applied). The answers are taken in the old order: the state only after the policy, the news as soon as it is there. The refusal of the state is kept for the start instead of being thrown at nobody, so the login, the invitation and the pending sign-in work as before. A link of a sign-in mail (`#code=`) signs in first and asks for no state and no news before; a reset link asks for neither. A visitor without a session gets a 401 for the news, a request more than before, and the news are asked for again after the login. [V] Client side only: three requests at once, no combined endpoint. Tests: `src/client/boot.test.ts`.
