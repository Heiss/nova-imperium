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
  while the warning stands the detection pauses.
* **[E]** „Fair spielen“ gets the owner's section on accounts
  ([Lexicanum texts](/features/lexicanum-texts.md)).

# Built (#540)

* **[V]** The marks (`src/server/game/account-device.ts`): every action of a
  signed-in account (`POST /api/action`, refused ones too) keeps, per minute,
  HMAC-SHA-256 hashes of its session token, its address, its device (class
  desktop, mobile or tablet, and the browser family: Edge, Opera, Samsung,
  Firefox, Chrome, Safari or other) and its version (the same with the major
  version). The salt is the file `address-salt` in the data directory,
  created at the first start (`src/server/address-salt.ts`). Nothing is kept
  while „Erkennung“ is off.
* **[V]** A device is known when the account used it on an earlier day (UTC)
  within the 30 days. So a device used for the first time today is not known
  yet, and a second session on it from another address is a case that day. A
  browser update gives a new version of the same device; only two versions in
  the same minute from two addresses count.
* **[V]** Sharing is checked at every action (`isSharing` in
  `src/server/game/account-watch.ts`): two marks of the minute with different
  sessions and different addresses, one of their devices unknown, or the same
  device with two versions. One session that changes its address (a phone
  between networks) is no case.
* **[V]** Contacts are a transport, an attack or a missile attack that reaches
  the planet of another account (`arrival.ts`). The game has no marketplace
  trade between players (the market exchanges with the bank), so no trade
  counts. The sweep of the server (hourly) reports a pair with a contact since
  the last sweep and a shared address within 30 days; a pair the admin
  confirmed is left out.
* **[V]** A case is one per kind and accounts while it is open; it counts each
  further detection (`times`, the last time). A new case goes into the audit
  log (`system`, `accountCase`); with „Automatisch sperren“ its accounts are
  suspended without an end, their sessions ended (`accountSuspend` in the
  audit log), never an admin and never one already suspended. The reason:
  „Automatisch gesperrt: Verdacht auf ein geteiltes Konto. Die Spielleitung
  prüft den Fall.“ or „… Verdacht auf Mehrfachkonten. …“. The admin lifts a
  suspension in the tab „Spieler“ and closes the case with „Erledigt“.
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
  request, „Beenden“; where each stands. The checks are
  `src/core/shared-connections.ts`.
* **[V]** The proxy check (`src/server/http/account-watch.ts`): every API
  request counts for its UTC day (in memory; a restart counts the day anew).
  A day with at least 200 requests and two accounts that acted warns when 95 %
  of its requests come from one address or from private addresses; a request
  with a forwarding header while the proxy is not trusted warns at once. The
  warning stands until a day after it was last seen; meanwhile nothing is
  kept, reported or suspended, and raising it deletes the marks of that day,
  which were taken behind the proxy. Each new warning is one entry in the
  error log (`proxyCheck`).
* **[V]** 30 days: the marks and contacts are deleted after 30 days, a closed
  case 30 days after it was closed; an open case stays until the admin closes
  it. Deleting an account deletes its marks, contacts and shared connections.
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
