---
type: log-entry
date: 2026-12-03T21:55
kind: Code
issues: [653, 540, 579, 597, 479]
---

#653, layer 2, the declared differences (owner, 2026-12-03): the differences the state may have after the upgrade from the last release are one file each in `src/test/upgrade-state/allowed/` (path, kind added/removed/changed, reason, source: a commit, a line of the OKF or of the code, a comment of the issue, or „untraceable“). A difference without an entry fails the compare, and so does an entry that matches nothing; `allowed.ts` reads and checks the folder (the file is named after its entry, no other field, a source in every entry), `allowed.test.ts` tests that. The folder is emptied at each release, because the tag moves then. The 14 entries are the 73 differences between 26.11.32 and the head of the day (accountWatch, sharedConnections, me.leadsGuild, the keys roundAchievements, roundDaily, roundGuilds and roundDailyWeakest in cfg, round.dailyWeakest, the booleans round.achievements, round.daily and round.guilds that became 1, achievements.daily.weakest and the amounts of the daily reward); their reasons come from the commits dfa5311b (#540), 2af243a2 (#579, #597) and 4f9d5f7a (#479) and the OKF files they name; the new amounts of the reward were not recomputed by hand. The compare is a step of the job „Migrations append-only“, which has the tags (`fetch-depth: 0`), after `pnpm install`; it takes about 5 s plus the install. With an entry removed, or one that matches nothing added, the compare fails.
