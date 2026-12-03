---
type: log-entry
date: 2026-12-03T16:00
kind: Code
issues: [657]
---

#657 (owner, 2026-12-02): the smoke test of the CI job „Docker image and Compose stack“ now runs what only the scratch image can show. `docker/smoke.sh` checks Intl for `Europe/Berlin` (summer +02:00, winter +01:00, German names) and `TZ=Europe/Berlin` without `/usr/share/zoneinfo`; sets up an authenticator app for a player and signs in with its code before and after a restart (the TOTP secret is sealed with the key of `NOVA_DATA_KEY_FILE`); checks that a missing and a wrong key file stop the start with a message; runs `nova backup` (mode 0600, the copy opens read-only with `integrity_check` ok and the `user_version` of the database, a refused second backup of the same second), `nova errors export` and `nova audit export`; and restores a backup. `docker/upgrade.sh` checks the backup of the old version and that of five automatic backups the newest three stay. `nova backup` names the count and size of all backups after each run (`backups: <n>`, `backup bytes: <sum>`; unit tests first). Each check was shown red against a deliberately broken image or script (no zone data, no `backup` and export commands, a backup of mode 0644, a retention of ten, a key file replaced before the restart) before it was green ([SQLite](/data/sqlite.md), [Tests](/ops/testing/kinds-of-tests.md)). Not part of it: the VAPID key over a restart, because `NOVA_WEB_PUSH` needs an HTTPS `NOVA_PUBLIC_URL` and the demo stack runs on HTTP (open question to the owner).
