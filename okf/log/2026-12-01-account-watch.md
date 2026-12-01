---
type: log-entry
date: 2026-12-01T03:31
kind: Feature
issues: [540]
---

The detection of account sharing and multiple accounts is built (#540), off by default. With the switch „Erkennung“ in the tab „Automatisierung“, the server keeps salted hashes of address, session and device for 30 days, reports two sessions of one account from two addresses in one minute when the devices do not match the account, and several accounts with one address and a transport or attack between them; „Automatisch sperren“ suspends the accounts of a new case until the admin decides (multiple accounts only for a transport, never for an attack). Players report a shared connection in „Optionen“, the admin confirms it in the new tab „Mehrfachkonten“, which also warns when the proxy hides the real addresses. After a security review the warning only warns, an account needs 7 days of play before it can be a case of sharing, and only signed-in actions count for the proxy check. „Fair spielen“ has the owner's section on accounts ([Account sharing and multiple accounts](/features/account-watch.md)).
