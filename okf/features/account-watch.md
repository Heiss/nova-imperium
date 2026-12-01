---
type: feature
title: Account sharing and multiple accounts
description: The detection of shared accounts (by a heuristic of devices) and of multiple accounts (one address and a contact), two server-wide switches, shared connections confirmed by the admin, addresses only as salted hashes for 30 days, and the check of the proxy (issue #540).
---

# Account sharing and multiple accounts

Issue #540. The owner (2026-11-30): sharing an account is not allowed; the
rule „Fair spielen“ says so; a check with an on/off switch; and the system
notices when a wrong proxy setup hides the real addresses.

# Decisions

* **[E]** Two kinds, detected apart (owner, 2026-11-30): **sharing** is two
  open sessions of one account with actions from two different addresses in
  the same minute; **multiple accounts** are several accounts with actions
  from the same address and an interaction between them (transports,
  marketplace trades, attacks on each other).
* **[E]** Sharing is judged by a heuristic of devices (owner, 2026-12-01): one
  person on a PC and a phone at once is no case. The server learns the known
  devices of an account (device class and browser family with its version,
  as a salted hash, 30 days); two addresses at once count only when the
  devices do not match the known ones, or when a known device's browser
  version differs between the two sessions.
* **[E]** Two server-wide switches: „Erkennung“ (detects and reports to the
  admin) and „Automatisch sperren“ (suspends the accounts of a detection until
  the admin decides, with the suspension of the admin panel).
* **[E]** Shared connections: a player names in „Optionen“ another player with
  whom he shares a connection; both agree and the admin confirms; a confirmed
  pair triggers no report of multiple accounts (sharing still counts).
* **[E]** Addresses are stored only as a salted hash (a secret salt per
  server), rolling 30 days; the admin sees no plain addresses.
* **[E]** The proxy check: the admin panel and the error log warn when almost
  all requests of a day come from one address or from private addresses, or
  when `X-Forwarded-For`/`X-Real-IP` arrive while `NOVA_TRUST_PROXY` is off;
  while the warning stands the detection pauses (changed by the security
  review to „warns only“, see below).
* **[E]** „Fair spielen“ gets the owner's section on accounts
  ([Lexicanum texts](/features/lexicanum-texts.md)).

# Built (#540)

* **[V]** The marks (`src/server/game/account-device.ts`): every action of a
  signed-in account (`POST /api/action`, refused ones too, within the limit of
  actions) keeps, per minute, HMAC-SHA-256 hashes of its session token, its
  address, its device (class desktop, mobile or tablet, and the browser
  family: Edge, Opera, Samsung, Firefox, Chrome, Safari or other) and its
  version (the same with the major version). The salt is the file
  `address-salt` in the data directory, created at the first start: written
  to a file of its own and linked to its name, so a crash leaves no half file
  and two starts at once share one salt; an empty or broken file stops the
  start (`src/server/address-salt.ts`). While „Erkennung“ is off nothing is
  computed, counted or kept.
* **[V]** A device is known when the account used it on an earlier day (UTC)
  within the 30 days. An account is no case of sharing before it has marks
  on 7 days before the day (the learning period, `LEARN_DAYS`; security
  review of the coordinator, 2026-12-01): the first days after the switch,
  after 30 days without play or after a new salt know no device. A browser
  update gives a new version of the same device; only two versions in the
  same minute from two addresses count.
* **[V]** Sharing is checked at every action (`isSharing` in
  `src/server/game/account-watch.ts`): two marks of the minute with different
  sessions and different addresses, one of their devices unknown, or the same
  device with two versions. One session that changes its address (a phone
  between networks) is no case.
* **[V]** Contacts are a transport, an attack or a missile attack that reaches
  the planet of another account (`arrival.ts`), kept at the time they happen.
  The game has no marketplace trade between players (the market exchanges
  with the bank), so no trade counts. The sweep of the server (hourly)
  reports every pair with a contact that no case holds yet and an address
  both used, both within 30 days in any order; the contacts it reports are
  marked and not reported again. A pair the admin confirmed is left out.
* **[V]** A case is one per kind and accounts while it is open; it counts each
  further detection (`times`, the last time). A new case goes into the audit
  log (`system`, `accountCase`). With „Automatisch sperren“ its accounts are
  suspended without an end, their sessions and login codes ended
  (`accountSuspend` in the audit log), never an admin and never one already
  suspended: a case of sharing when it is new; a case of multiple accounts
  only for a transport between the two, at every report with a new
  transport. An attack or a missile attack opens a case for the admin and
  never suspends, neither the attacker nor the defender (security review,
  2026-12-01). The reason: „Automatisch gesperrt: Verdacht auf ein geteiltes
  Konto. Die Spielleitung prüft den Fall.“ or „… Verdacht auf
  Mehrfachkonten. …“. The admin lifts a suspension in the tab „Spieler“ and
  closes the case with „Erledigt“.
* **[V]** The switches are server-wide settings of the tab „Automatisierung“
  (`BOT_SETTINGS`), saved and audited with the brakes of #468, off by default,
  kept across rounds: „Erkennung von Kontoteilung und Mehrfachkonten“ and
  „Automatisch sperren“ (works only with „Erkennung“ on). Not in the universe
  settings: those are values of the round.
* **[V]** The tab „Mehrfachkonten“ of the admin panel: the proxy warning, the
  cases (kind, accounts by name, first and last time, how often, the
  contacts), and the shared connections both players agreed to with
  „Bestätigen“. Confirming a pair and closing a case are admin actions,
  audited as `admin.write`.
* **[V]** The box „Gemeinsamer Internetanschluss“ in „Optionen“ (section
  „Account“): „Melden“ with a player's name, „Bestätigen“ and „Ablehnen“ of a
  request, „Beenden“; where each stands. A refused request locks a new one of
  its asker for 24 hours (the refused row stays until then, then any of the
  two may ask again); a player has at most 5 open requests. The checks are
  `src/core/shared-connections.ts`. The box works while „Erkennung“ is off
  too.
* **[V]** The proxy check (`src/server/http/account-watch.ts`): only the
  actions of signed-in accounts count, within the limit of actions, never
  another request (no health check, nothing without a sign-in); per UTC day,
  in memory (a restart counts the day anew; at most 10,000 addresses a day
  are told apart, the most actions of one address are kept as they come). A
  day with at least 200 actions and two accounts that acted warns when 95 %
  of them come from one address or from private addresses; at least 10
  actions of at least two accounts with a forwarding header while the proxy
  is not trusted warn too. The warning stands until a day after it was last
  seen and is one entry in the error log (`proxyCheck`). It only warns: the
  watch goes on and no mark is deleted (security review, 2026-12-01: a
  warning that paused the watch could be raised from outside); the admin
  decides. This changes the owner's „pauses“.
* **[V]** 30 days: the marks and contacts are deleted after 30 days, a closed
  case and a refused request 30 days after closing or refusing; an open case
  stays until the admin closes it. Deleting an account deletes its marks,
  contacts and shared connections.
* **[V]** No round switch: the feature is part of account and admin, the core
  of [A switch for every feature](/ops/feature-switches.md); its own two
  switches are server-wide.
* **[V]** The operator's side, the PROXY protocol of a TCP proxy and the salt
  file: `docs/operations.md`, „Client addresses and the account watch“.

## Geprüft durch

* `src/server/game/account-watch.test.ts`, `src/server/http/account-watch.test.ts`,
  `src/server/http/account-watch.routes.test.ts`,
  `src/server/game/shared-connections.test.ts`,
  `src/server/game/account-device.test.ts`, `src/server/address-salt.test.ts`,
  `src/server/db/upgrades/20261201T0300-account-watch.test.ts`.
