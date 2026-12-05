---
okf_version: "0.2"
---

# Overview

* [Overview and goals](/overview.md) - purpose, scope, legend of the markers (E/V/U)
* [History of the decisions](/history.md) - how the project came to be, from version 1 to this setup
* [Open points](/open-points.md) - what the owner still decides or checks

# Architecture

* [System architecture](/architecture/system.md) - components, request flow, the game clock
* [Design patterns](/architecture/patterns.md) - catalog components, economy events, missions, repositories, Svelte components, feature folders, migration order
* [Checks of the server actions](/architecture/action-checks.md) - audit of #214, where each action checks, what the browser repeats, where they disagree, the follow-up pull requests
* [Limits and shared checks](/architecture/limits.md) - every limit one constant in src/core, the same check and words on server and client, the ratchet of the bounds written as numbers (#581)
* [Determinism of the rules](/architecture/determinism.md) - #556: units in the order of the game, affordability with whole stocks, a frozen table of powers, lists with ORDER BY
* [Typed access to the backend](/architecture/typed-routes.md) - every route defined once with zod schemas, checked on the server, called through the generated SDK; the build check (409) and the one network module of the client; the ratchet of the type escapes (#560)
* [Data exchange and realtime](/architecture/realtime.md) - polling of the full state today, Server-Sent Events decided, requirements on the proxies, Cobalt27 rejected
* [Performance and maintainability audit](/architecture/performance-audit.md) - measurements of 2026-11-28 on server, client, tests and image, the issues #479 to #484, what is not measured
* [Stack evaluation](/architecture/stack-evaluation.md) - Rust with rust-anything, WebAssembly and Bun checked on 2026-11-28, none recommended [V]
* [Docker operation](/architecture/docker.md) - services, volumes, secrets, hardening
* [SQLite storage](/data/sqlite.md) - schema, migrations, transactions, backup

# Features

* [Colony ships](/features/colonization.md) - founding and managing colonies
* [The first hours](/features/v3-first-hours.md) - the owner's ideas on leading a player in: research opens coordinates, space flight, messages and the guild in turn, the interface grows; stages of the study [V]
* [Politics, peoples and vassals](/features/v3-politics.md) - the owner's ideas on succession, democratisation, tyranny, native species and vassals; collected, not yet designed
* [The long game](/features/v3-long-game.md) - proposal [V]: how the ideas of the study become one game - six epochs, four threads, careers, sectors, battles on the map, time scale
* [Ideas of the interface study V3](/features/v3-study-ideas.md) - what the owner asked for on 2026-12-05: macropolis and pit, star types, black holes, Dyson sphere and astrophage, missions, inventory, experience; proposals of the study [V]
* [Interface v2 and planet types](/features/interface.md) - icon set, phone navigation, animated planets, planet type rule
* [Requirements list](/features/requirements.md) - all unmet requirements, startable ones with a button
* [Nanitenfabrik](/features/nanite-factory.md) - halves building and shipyard times, shared shipyard lock
* [Grimdark naming](/features/naming.md) - rename of all display names (#94), the names, what is applied, short and long texts
* [Ionengeschütz, Plasmawerfer and shield domes](/features/defense-ion-plasma-domes.md) - defense of #50, domes once per planet
* [Ionentechnik, Plasmatechnik, Gravitonforschung and IFN](/features/research-ion-plasma-graviton.md) - new research of #49, energy check of Gravitonforschung, research on any planet with a lab, research network
* [Explanation texts](/features/explanation-texts.md) - long texts with a display option per player (#63)
* [Cancelling a shipyard order](/features/shipyard-cancel.md) - every order of the shipyard list can be cancelled, units not done yet are refunded in full, units done stay (#258)
* [Game clock that can be paused](/features/game-clock.md) - `nova clock pause|resume|status|advance`, a game clock next to the wall clock, fast-forward only on demo and test instances (#654)
* [Level overview](/features/level-overview.md) - a ▤ next to the „?“ unfolds the next levels of a building or research with cost, time, effect and the difference to today, an option per player (#187)
* [Lexicanum](/features/lexicanum.md) - in-game lexicon of stage 1: an article per catalog entry and mission computed from the rules, side panel and page, search, shared level table (#285, #187)
* [Lexicanum texts](/features/lexicanum-texts.md) - review list of the texts Claude drafted for the Lexicanum: words before the formulas, mission texts, keywords, all [V] until the owner confirms them (#285)
* [Late-game combat ships](/features/late-game-ships.md) - Schlachtkreuzer, Zerstörer, Bomber, Todesstern of #56, classic values, drive switch
* [Solarsatellit](/features/solar-satellite.md) - energy satellite of #46, temperature formula, share, battle role
* [Fusionskraftwerk](/features/fusion-reactor.md) - deuterium-burning power plant of #47, throttling at an empty stock
* [Cargo buttons of the fleet form](/features/fleet-cargo.md) - „alles (gleichmäßig)“ fills the holds evenly, an „alles“ under each cargo field loads only its resource (#240)
* [Deploy mission „Verlegung“](/features/deploy.md) - moving ships and cargo to another own planet for good (#129)
* [Planet fields and the Weltenschmiede](/features/fields.md) - limited fields per planet and the building that adds them (#51)
* [Bergungsbarke, Trümmerfelder and „Bergung“](/features/debris.md) - debris of destroyed ships and the harvest mission (#45)
* [Moons](/features/moons.md) - moons from debris, Mondzitadelle, Auspex-Phalanx and Warp-Tor (#53), the mission Mondbruch (#95)
* [Auspex-Sondenschiff](/features/auspex-probe-ship.md) - proposed stationary scan ship that consumes Spähschädel, alternative to the moon Phalanx (proposal, open points O35)
* [Endzeit](/features/endzeit.md) - the admin's gift fleet with everything unlocked for a mass battle at the end of a round (#161)
* [Error log and problem reports](/features/error-log.md) - server and browser errors, problem reports, admin tab „Fehler“ and download (#126)
* [Changelog in the game](/features/changelog.md) - „Neuigkeiten“, update message and hint from CHANGELOG.md
* [Sign-in with a second factor](/features/sign-in.md) - passkey, or password with the mail code (on by default, sent in the background, again after 30 s, a link for the browser of the sign-in), or the code of an authenticator app (#401)
* [Push settings per kind](/features/push-settings.md) - which kinds of Web Push a player gets, per account for all devices (#192)
* [Guild ranks](/features/guild-ranks.md) - ranks with configurable rights, one Leitung, order, default rank, checked on the server (#163)
* [Guilds on or off per round](/features/guild-switch.md) - one switch „Gilden (mit Chat)“ in the dialog „Neue Runde“, off deletes the guilds and the server refuses every guild action (#191)
* [Guild log](/features/guild-log.md) - a page with the actions of the guild's management for the right „Protokoll lesen“, texts only as „geändert“, deleted each round, 500 entries (decided, not built)
* [Guild chat](/features/guild-chat.md) - one chat per guild with three rights of the ranks, events of the server, a red mark on „Gilden“, 500 messages, deleted each round, read by the admin with an audit entry (#169)
* [Vacation mode](/features/vacation-mode.md) - pause the account, production stops, everything protected, minimum duration per round (#223)
* [Main planet](/features/main-planet.md) - the „Hauptplanet“ chosen in the options decides navigation and research, every switch locks it for a time set per round (#221)
* [Abandon a colony](/features/abandon-colony.md) - give up a colony without running references, everything lost with its moon, position locked per round (#224)
* [Own activity and play time](/features/own-activity.md) - private statistics per account and round in UTC days, sessions after 30 minutes (#231, #232)
* [Holding, alliance depot and attack unions](/features/holding-acs.md) - holding at other players, the depot later, attack unions with classic limits, who may join per round (#55, #225, #227)
* [Account sharing and multiple accounts](/features/account-watch.md) - a server-wide switch, no automatic suspension, a heuristic of devices, shared connections, salted hashes for 30 days, the proxy check (#540)
* [Buddy list](/features/buddy-list.md) - mutual friendships, name and contact only, kept across rounds (#227)
* [Private messages](/features/private-messages.md) - conversations between two players in „Nachrichten“, a block list, „only friends“, a push without the text, „Melden“ to the admin, kept until the round ends, 500 per conversation (#226)
* [Espionage defense and fleet recognition](/features/espionage-defense.md) - detection chance of probes, activity in the Auspex-Bericht, thresholds 2/4/8 for incoming fleets (#175, #228)
* [Activity indicators](/features/activity-indicators.md) - activity per planet and inactivity per account in the Sternenkarte, set by a login and manual actions (v0.77b), classic thresholds per round (#229)
* [Missiles](/features/missiles.md) - silo, anti-ballistic and interplanetary missiles with classic values (#54)
* [Expeditions and position 16](/features/expeditions.md) - Expeditionstechnik, outcomes, slots and holding time, debris at position 16 (#93)
* [Highscore categories](/features/highscore-categories.md) - Gesamt, Wirtschaft and Militär, by number or by resources (#422; the four of #78 before)
* [Round archive, reports and history](/features/round-archive.md) - the archive of an ended round written at the close, reports, history across rounds, the thin Runden-Rewind (#235)
* [Demolition of buildings](/features/demolition.md) - one level per order, refund factor −100 % to +100 % and time share per round (#202)
* [Surveying free positions](/features/survey.md) - the mission „Vermessung“ with Spähschädel, the research „Auspex-Kartographie“, report tiers, loss and the values fixed for the colony (#190)
* [Marketplace](/features/marketplace.md) - exchange resources at ratios per pair with moving prices, the Handelsposten lowers the fee, cap by the free storage, limit per player per day (#171)

* [Invitations](/features/invitations.md) - registration only by invitation, mail or copied link
* [Admin](/features/admin.md) - operator roles, diagnostics, audit log, moderation and live universe settings
* [Check for automated play](/features/bot-check.md) - „Automatisierung prüfen“ per player for the admin, raw facts from the server since the switch-on, 30 days, no score, the rule „Fair spielen“ (#181)
* [Round, administration and sign-in update](/features/release-checklist.md) - combined release checklist

# Security

* [Security measures](/security/review.md) - what protects accounts, data and the browser, and what is open

# Operations

* [Test strategy](/ops/testing.md) - unit, equivalence, E2E, accessibility, mutation, gates
* [Configuration](/ops/config.md) - environment variables, secret files, fail closed
* [Branching and release](/ops/branching-release.md) - pull requests with changelog fragments, CI Gate, release pull request, CalVer tags, hotfixes, Renovate
* [v3](/ops/v3.md) - the foundation to main in normal releases, the features on a v3 branch released together, test features in the admin panel (#351)
* [Release loop](/ops/loop.md) - the Claude Projects coordinator with `.claude/loop.md` and at most two issue threads (brief: `.claude/memory.md`): plan with the owner, clarify, build, make the release ready, keep it ready until the owner merges it
* [Pilot "Map the fog"](/ops/fog-pilot.md) - larger features: map the unknowns before „Geklärt“, slice by verifiable behaviour, audit the decisions made while building; worked example: the attack union
* [Abuse review](/ops/abuse-review.md) - before a feature goes in, check its abuse potential alone and combined with other features (hiding fleets, loops, multi-accounts); mandatory section on every feature page, a ratchet for the old pages (owner, 2026-12-05)
* [Briefs for subagents](/ops/subagent-briefs.md) - what a task for a building subagent contains, the rules to state every time, and what went wrong before
* [Languages](/ops/language.md) - development in English, game interface in German
* [Defaults stay inside](/ops/defaults.md) - a fresh instance is closed and talks to nobody
* [Code checks as ratchets](/ops/code-checks.md) - short names, single-feature code in src/core, client parts, the hint on wide changes and the older patterns as checks that may only shrink (#546)
* [A switch for every feature](/ops/feature-switches.md) - every feature outside the core gets an on/off switch per round, classic and comfort features included
* [Documentation website](/ops/website.md) - Starlight site on GitHub Pages from okf/ and docs/, with agents.md

# Log

* [Update log](/log/) - one file per entry in `log/`, newest first
