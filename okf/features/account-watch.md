---
type: feature
title: Account sharing and multiple accounts
description: The detection of shared accounts (by a heuristic of devices) and of multiple accounts (one address and a contact), a server-wide switch, no automatic suspension, shared connections confirmed by the admin, addresses only as salted hashes for 30 days, and the check of the proxy (issue #540).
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
  marketplace trades, attacks on each other). The contacts are a transport,
  an attack, a missile attack, a deployment and a hold (owner, 2026-12-01;
  not espionage).
* **[E]** Sharing is judged by a heuristic of devices (owner, 2026-12-01): one
  person on a PC and a phone at once is no case. The server learns the known
  devices of an account (device class and browser family, as a salted hash);
  two addresses at once count only when a device is not a known one.
* **[E]** A device is known when it was seen on an earlier day of the game (00:05 UTC, #517) within the
  last 7 days (owner, 2026-12-01; a change from 30). Two versions of one
  device within one minute from two addresses are no sign of their own
  (owner, 2026-12-01; a change): no browser version is kept.
* **[E]** One server-wide switch, „Erkennung“ (detects and reports to the
  admin), in „Automatisierung“. **No automatic suspension at all** (owner,
  2026-12-01; a change, also not for a transport between two accounts):
  every case is a note for the admin, who decides.
* **[E]** Shared connections (owner, 2026-11-30, #540): a player names in „Optionen“ another player with
  whom they share a connection; both agree and the admin confirms; a confirmed
  pair triggers no report of multiple accounts (sharing still counts).
* **[E]** Addresses are stored only as a salted hash (#540; a secret salt per
  server), rolling 30 days; the admin sees no plain addresses.
* **[E]** An account is deleted (owner, 2026-12-02, #540, option 4): its id is
  removed from the open cases (the accounts and the senders of the contacts)
  and from the audit lines of the cases, marked „(gelöscht)“; a case with
  fewer than two living accounts is closed by itself; closed cases are
  deleted after 30 days as before. Two open cases that become equal are
  merged [V] (the unique key of an open case). **[V]** The audit line of a
  confirmed shared connection (`confirmSharedConnection`, the pair in its
  detail) is rewritten the same way, so no deleted id stays in the audit; a
  closed case is not touched (the decision covers the open ones). The
  contacts of an open case only grow while it stays open: a contact is added
  once (a repeated report does not duplicate it), and no cap is set [V]
  (known; a value would be invented).
* **[E]** The proxy check: the admin panel and the error log warn when, on a
  day with 200 actions of at least two accounts, 90 % of the actions within
  12 hours come from one address or from private addresses (owner,
  2026-12-01; a change from 95 % of a day), or when `X-Forwarded-For`/
  `X-Real-IP` arrive while `NOVA_TRUST_PROXY` is off. It only warns, it never
  pauses the detection (owner, 2026-12-01, accepting the security review).
* **[E]** The salt file stays in the data volume; D5 of #181 is adjusted:
  players are told about the shared-connection check (owner, 2026-12-01):
  the section „Ein Konto, eine Person“ of „Fair spielen“ says that the
  Spielleitung can check shared connections and simultaneous sign-ins; the
  D5 notes in [Lexicanum texts](/features/lexicanum-texts.md) and
  [Bot check](/features/bot-check.md) say so.
* **[E]** „Fair spielen“ gets the owner's section on accounts (#540)
  ([Lexicanum texts](/features/lexicanum-texts.md)).

# Built (#540)

* **[V]** The marks (`src/server/game/account-device.ts`): every action of a
  signed-in account (`POST /api/action`, refused ones too, within the limit of
  actions) keeps, per minute, HMAC-SHA-256 hashes of its session token, its
  address, its device (class desktop, mobile or tablet, and the browser
  family: Edge, Opera, Samsung, Firefox, Chrome, Safari or other); no
  version of the browser. The salt is the file
  `address-salt` in the data directory, created at the first start: written
  to a file of its own and linked to its name, so a crash leaves no half file
  and two starts at once share one salt; an empty or broken file stops the
  start (`src/server/address-salt.ts`). While „Erkennung“ is off nothing is
  computed, counted or kept.
* **[V]** A device is known when the account used it on an earlier day of the game (00:05 UTC, #517)
  within the last 7 days (`KNOWN_DAYS`; the marks themselves are kept 30
  days). An account is no case of sharing before it has marks on 7 days
  before the day (the learning period, `LEARN_DAYS`; security review of the
  coordinator, 2026-12-01): the first days after the switch, after a long
  pause or after a new salt know no device.
* **[V]** Sharing is checked at every action (`isSharing` in
  `src/server/game/account-watch.ts`): two marks of the minute with different
  sessions and different addresses, one of their devices unknown. One session that changes its address (a phone
  between networks) is no case.
* **[V]** Contacts are a transport, an attack, a missile attack, a deployment
  or a hold that reaches the planet of another account (`arrival.ts`), kept at the time they happen.
  The game has no marketplace trade between players (the market exchanges
  with the bank), so no trade counts. The sweep of the server (hourly)
  reports every pair with a contact that no case holds yet and an address
  both used, both within 30 days in any order; the contacts it reports are
  marked and not reported again. A pair the admin confirmed is left out.
* **[V]** A case is one per kind and accounts while it is open; it counts each
  further detection (`times`, the last time). A new case goes into the audit
  log (`system`, `accountCase`). Nothing is suspended and no session ended;
  the admin suspends by hand in the tab „Spieler“ when they decide so, and
  closes the case with „Erledigt“. The tab names a contact by the game's
  name of its mission.
* **[V]** The switch is a server-wide setting of the tab „Automatisierung“
  (`BOT_SETTINGS`), saved and audited with the brakes of #468, off by
  default, kept across rounds: „Erkennung von Kontoteilung und
  Mehrfachkonten“. Not in the universe settings: those are values of the
  round.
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
  another request (no health check, nothing without a sign-in); in memory (a
  restart counts anew). A day (UTC) with at least 200 actions and two
  accounts that acted warns when 90 % of the actions of the last 12 hours (a
  sliding window, owner, 2026-12-01, Q12; it goes on over the end of the
  day) come from one address or from private addresses (at most 10,000
  addresses of the window are told apart; an action leaves the window 12
  hours after it came); at least 10
  actions of at least two accounts with a forwarding header while the proxy
  is not trusted warn too. The warning stands until a day after it was last
  seen and is one entry in the error log (`proxyCheck`). It only warns: the
  watch goes on and no mark is deleted (security review, 2026-12-01: a
  warning that paused the watch could be raised from outside); the admin
  decides; the owner confirmed it (2026-12-01). The admin reads „Fast alle
  Aktionen eines halben Tages …“ ([V]).
* **[V]** 30 days: the marks and contacts are deleted after 30 days, a closed
  case and a refused request 30 days after closing or refusing; an open case
  stays until the admin closes it. Deleting an account deletes its marks,
  contacts and shared connections.
* **[V]** No round switch: the feature is part of account and admin, the core
  of [A switch for every feature](/ops/feature-switches.md); its own switch
  is server-wide.
* **[V]** The operator's side, the PROXY protocol of a TCP proxy and the salt
  file: `docs/operations.md`, „Client addresses and the account watch“.

## Checked by

* `src/server/game/account-watch.test.ts`, `src/server/http/account-watch.test.ts`,
  `src/server/http/account-watch.routes.test.ts`,
  `src/server/game/shared-connections.test.ts`,
  `src/server/game/account-device.test.ts`, `src/server/address-salt.test.ts`,
  `src/server/db/upgrades/20261201T0300-account-watch.test.ts`.
