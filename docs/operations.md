# Operations

## Reverse proxy

Our Caddy serves plain HTTP on `127.0.0.1:8080` and sets the security headers
(strict Content-Security-Policy). Your proxy adds HTTPS and forwards everything.
It must pass the client address in `X-Forwarded-For`; Caddy believes it only
from `NOVA_TRUSTED_PROXIES` (default: private address ranges).

Caddy as the proxy on the host:

```caddyfile
nova.example.org {
	reverse_proxy 127.0.0.1:8080
}
```

nginx:

```nginx
server {
    listen 443 ssl;
    server_name nova.example.org;
    # ssl_certificate ...; ssl_certificate_key ...;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

These two snippets were written from the documentation of Caddy and nginx and
not run against a real installation (see `okf/open-points.md`).

Set HSTS in your proxy if you want it; the game does not set it, because only
the proxy knows that HTTPS is in place.

### Client addresses and the account watch

The detection of account sharing and multiple accounts (#540, tab
„Automatisierung“ of the admin panel, off by default) needs the real address of
every player. The game reads `X-Real-IP`, which our Caddy sets from the
address it trusts (`NOVA_TRUST_PROXY=1` in `compose.yaml`). Every proxy in
front of Caddy must pass the client address on:

- An HTTP proxy (for example nginx or Caddy) sets `X-Forwarded-For`, and its
  address is in `NOVA_TRUSTED_PROXIES`.
- A proxy that forwards TCP (for example HAProxy in `mode tcp`) or a tunnel
  cannot add a header: it must send the PROXY protocol (`send-proxy` in
  HAProxy), and the next proxy must accept it. Without it every player seems
  to come from the address of that proxy.

The game warns in the admin tab „Mehrfachkonten“ and in the error log when,
on a day with 200 actions of at least two accounts, 90 % of the actions of
the last 12 hours (a sliding window) come from one address or from
private addresses, or when actions of several accounts carry `X-Forwarded-For`/`X-Real-IP` while
`NOVA_TRUST_PROXY` is off. Only actions of signed-in players count, not the
health check. The warning stands until a day after it was last seen; it only
warns, so check the proxy before you decide a case. The watch never suspends
an account by itself; every case waits for the admin.

Addresses, sessions and devices are kept only as keyed hashes (HMAC-SHA-256)
for 30 days. The key is the file `address-salt` in the data volume, created at
the first start (mode 0600). Without it the hashes cannot be checked against
an address; with it they can, for every address one tries. Keep it out of
anything you share, as you would the database; a backup of the volume holds
both. Deleting it makes all kept hashes meaningless (they are gone after 30
days anyway).

## Operator commands

```bash
docker compose exec app nova invite friend@example.org   # invitation (prints the link)
docker compose exec app nova admin Name                   # make admin
docker compose exec app nova unadmin Name                 # take admin away
docker compose exec app nova admins                       # list admins
docker compose exec app nova maintenance on               # keep players out („Wartung“)
docker compose exec app nova maintenance off              # let them back in
docker compose exec app nova maintenance status
docker compose exec app nova clock pause                  # stop the game time (players can still act)
docker compose exec app nova clock resume                 # let it run on from the moment of the pause
docker compose exec app nova clock status
docker compose exec app nova clock advance 3h             # demo and test instances only
```

### The game clock

`nova clock` works on the game clock only (#654): production, flights, queues,
rounds and rewards. Sessions, login codes, rate limits, the audit and error
log, mails and push always run in real time. While the clock is paused,
players can still act; their actions are taken at the frozen game time and
run on after `resume`, which continues from the moment of the pause, so
nobody loses time. `advance <duration>` (`90s`, `15m`, `3h`, `2d`, `1h30m`,
at most one year; no rewind) is refused unless the instance was started with
`TZ` (`compose.yaml` passes `TZ` from `.env`, `Europe/Berlin` unless set, as the night protection always held in Berlin; the server without Compose and without `TZ` runs in UTC) is the time zone of the server: the hours of the night protection hold exactly in it, also across a change of daylight saving time, and the admin panel shows it next to them (#519). `NOVA_INSTANCE=demo` or `test` (`compose.demo.yaml` sets `demo`; `compose.yaml` passes `NOVA_INSTANCE` from `.env`, production unless set). The state is stored in the database; the
running server notices it at its next request or beat. Every change is
written to the audit log as `source: operator`.

Commands that need no shell in the container (and none starts a migration, so
they also work while the server is stopped after a refused migration; each is
written to the audit log as `source: operator` where the database can take it):

```bash
docker compose exec app nova version                      # the version of the image
docker compose exec app nova whoami                       # the numeric user id the server runs as
docker compose exec app nova config check                 # the effective settings, secrets only as set/unset
docker compose exec app nova health                       # asks /healthz; exit code 0 = ok
docker compose exec app nova health --cmdline             # the command line of process 1
docker compose exec app nova backup                       # verified copy in /data/backups (0600), then the count and size of all backups; game writes wait briefly; the lock time is printed
docker compose exec app nova db check                     # integrity_check and foreign_key_check
docker compose exec app nova migrations status            # applied and pending migrations
docker compose exec app nova stats                        # players, planets, fleets, schema, size
docker compose exec app nova push key                     # the public key of web push (the private one is never printed)
docker compose cp app:/data/backups/nova-<time>.sqlite .  # take the backup out of the container
```

Accounts and exports (each is written to the audit log as `source: operator`; an
admin account can be managed here as well, the web panel refuses that):

```bash
docker compose exec app nova user show Name                    # record: id, mail, admin, suspension, sessions, app, passkeys
docker compose exec app nova user suspend Name 24 "Spam"      # hours 0 to 720 (0 = until lifted) and a reason
docker compose exec app nova user unsuspend Name
docker compose exec app nova user logout-all Name              # ends every session
docker compose exec app nova password-link Name                # a link that sets a new password (30 minutes, once a minute)
docker compose exec app nova errors export --days 30           # ZIP of the error log in /data/exports
docker compose exec app nova audit export --days 30            # the audit log as JSON Lines in /data/exports
docker compose cp app:/data/exports/<file> .                    # take it out of the container
```

## Maintenance

Players get HTTP 503 with a German maintenance message and the header
`Nova-Maintenance`; an open game shows a banner and checks back every 15
seconds. This happens in four cases:

| Case                                                       | Who answers                                      | `/healthz` |
| ---------------------------------------------------------- | ------------------------------------------------ | ---------- |
| A migration runs (with its backup)                         | the game (`update`)                              | 503        |
| A migration was refused (no good backup, failed migration) | the game (`stopped`)                             | 503        |
| `nova maintenance on`                                      | the game (`planned`)                             | 200        |
| The game does not answer (starting, crashed, stopped)      | Caddy, `docker/maintenance.html` (`unreachable`) | –          |

After a refused migration the game does not exit: it stays in maintenance,
never opens the database and stays unhealthy, so Docker does not restart it
in a loop and it is back after a reboot. The reason is in
`docker compose logs app`. Fix it (see Updates) and restart the container.
`nova maintenance` works without the database, so it also runs during a
migration. The switch is the file `maintenance` in the data volume.

## Logs and health

```bash
docker compose ps
docker compose logs -f app
```

`GET /healthz` answers `{"ok":true}` when the server and its database work;
Docker uses it as the health check of `app`.

## Backup and restore

The database is the file `nova.sqlite` (with `-wal` and `-shm`) in the volume
`nova-imperium_data`. A consistent copy, with the game stopped for a moment:

```bash
docker compose stop app
docker run --rm -v nova-imperium_data:/data -v "$PWD":/backup alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf \
  sh -c 'umask 077 && tar czf /backup/nova-data-$(date +%F).tgz -C /data .'
docker compose start app
```

Restore into the same volume:

```bash
docker compose stop app
docker run --rm -v nova-imperium_data:/data -v "$PWD":/backup alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf \
  sh -c 'rm -rf /data/* && tar xzf /backup/nova-data-YYYY-MM-DD.tgz -C /data && chown -R 1000:1000 /data'
docker compose start app
```

The backup is a copy of the database: `umask 077` makes the tarball readable
for you only, and the image is pinned by its digest (Renovate keeps it current).
The server itself runs with `umask 077`, so its database files are `0600`.

Keep `.env` and `secrets/` in your own backup as well; they are not in Git.

**The data key** (`secrets/data_key`) seals the TOTP secrets, the push keys and
the auth secrets of the push devices in the database. Back it up **apart from
the data**: whoever has both can read the secrets, and without it they are
lost (players then set up the authenticator app again and the browsers
subscribe to push again). `docker/init-env.sh` makes it once and never
overwrites it; do not replace it on a server that has data. An older backup
(also the automatic `nova.sqlite.vN.bak`) from before the key was used still
holds those secrets in plain text: delete it when it is not needed.

## Releases

A release is the merge of the release pull request „Release <version>“. It
is created when the owner says so (the workflow „Release pull request“ is
started by hand) and kept up to date after every push to `main` while it is
open: it bundles the German changelog fragments in `changes/` into
`CHANGELOG.md`, sets the next version in `VERSION` and lists the pull
requests since the last release. It changes nothing else and runs no
expensive check: it relies on the results of `main`. After the merge and its
CI push run, `tag.yml` tags the commit with the version in `VERSION`, and the
tag publishes the image and a GitHub release with the changelog section as
notes. Tags use `YY.M.MICRO` in
Europe/Berlin, starting at 1 each month (up to 26.12.0 at 0). Details and the flow diagram:
`okf/ops/branching-release.md`.

The image contains `CHANGELOG.md` and `VERSION`. The game shows the
changelog under „Neuigkeiten“; on the first start of a newer version every
player gets one message with the first three entries since the version that
ran before. The very first start with this feature tells the players about
the running version only.

Setup: install the release GitHub App on this repository with Contents and
Pull requests read and write. Create the environment `release` with the
deployment branches `main` and `hotfix/**`, set its secret
`RELEASE_APP_PRIVATE_KEY` to the App's PEM key (not as a repository secret),
and set the Actions variable `RELEASE_APP_ID`. Create the label `kein-changelog` for pull requests that
players cannot notice. To restrict tag creation to the release App, grant
only that App bypass access in the tag ruleset.

Hotfix while `main` holds unreleased work: create `hotfix/<name>` from the
last release tag, merge the fix into it through a pull request, merge its
release pull request, then merge `hotfix/<name>` back into `main`.

```bash
git push origin '26.11.19^{commit}:refs/heads/hotfix/26.11.20'
```

Security hotfixes run by themselves: every hour and after every release, the
workflow „Security hotfix“ scans the image of the newest release with Trivy.
A hole rated High or Critical (npm packages by GitHub's rating) that has a
fix starts `hotfix/sec-<id>` from the release tag with the fixed versions
or the newest base image; its pull request and its release pull request
merge themselves when the CI Gate is green, so `stable` gets the fix without
the unreleased work of `main`. An issue „Sicherheits-Hotfix sec-<id>“
reports it; merge the pull request `hotfix/sec-<id>` → `main` afterwards.
The image installs Debian's security updates in its build stage and copies
Node with the libraries it needs into an image without a shell (`FROM
scratch`), so a fix in Debian does not wait for a new official Node image. There
is no shell and no other program in the container: use `nova <command>` and
`docker compose cp`.
Setup: Dependabot alerts on, Dependabot security updates off (Renovate
opens those pull requests), „Allow auto-merge“ on, and the release App as
bypass in the ruleset that restricts creating `hotfix/**`.

## Updates

Images are published for release tags with successful CI (`ghcr.io/nova-imperium-game/nova-imperium`,
CalVer like `26.11.0`). Pin a version in `.env` and pull it:

```bash
# NOVA_VERSION=26.11.0 in .env
docker compose pull
docker compose up -d
```

**Upgrade to the version with the data key (#620).** The server does not start
without `secrets/data_key`. Before you update an existing installation, run
`docker/init-env.sh` once: it creates only the missing file and never overwrites
a file that exists. Then back the key up **apart from the data** (see
„Backup and restore“). At its first start the new version seals the TOTP
secrets, the push keys and the push auth secrets that are still stored in plain
text; an older backup from before that still holds them in plain text.

Every release image has a provenance attestation (where and how it was built),
stored in the registry next to it. Check it before you run an image:

```bash
gh attestation verify oci://ghcr.io/nova-imperium-game/nova-imperium:26.11.0 --repo nova-imperium-game/nova-imperium
```

Tags: `26.11.0` for every release, `latest` and `stable` for the newest
release, and `next` for the newest state of `main`: it is built after every
green CI run of a push to `main` and shows what the next release brings, for
example on a test server with `NOVA_VERSION=next`. Its `VERSION` holds the
short commit, so the game shows no version and sends no update message, and
the image names the commit in its label `org.opencontainers.image.revision`.
Do not run `next` on the production world: its database migrations are not
released yet.

A rollback is the previous tag. Database migrations run at the start and are
not undone by an older image (an older image refuses a newer database instead
of damaging it). Before it migrates an existing database, the server writes a
consistent copy with the old schema version next to it, for example
`nova.sqlite.v8.bak`, and keeps the newest three. It checks the copy first
(integrity, schema version, rows per table); if the copy cannot be written
or fails the check, the server does not migrate and stays in maintenance
(see Maintenance). A migration runs in one transaction: if it fails, the
server stays in maintenance, the database stays unchanged and the error
names the backup. To roll back after a migration,
stop the app, put the backup in place and start the previous tag:

```bash
docker compose stop app
docker run --rm -v nova-imperium_data:/data alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf sh -c \
  'cp /data/nova.sqlite.v8.bak /data/nova.sqlite && rm -f /data/nova.sqlite-wal /data/nova.sqlite-shm && chown 1000:1000 /data/nova.sqlite'
# NOVA_VERSION=<previous tag> in .env
docker compose up -d
```

The automatic copy lives in the same volume; keep your own backup (above)
against the loss of the volume.

## Account security

Players can change their password in **Hilfe & Optionen**. With SMTP configured,
**Passwort vergessen?** sends a single-use link to the registered address. The
link expires after 30 minutes. A password change or reset signs out all sessions.

A sign-in with a password asks for a six-digit email code
(`NOVA_EMAIL_LOGIN_CODES`, on by default since #401). The server does not start
without SMTP while it is on; set `NOVA_EMAIL_LOGIN_CODES=0` to sign in without
it. Codes expire after ten minutes and allow five attempts. The code form
comes at once and the mail is sent in the background; after 30 seconds the
player can ask for a new code. A mail that fails shows in the admin's error
log. The mail also carries a link that signs in only the browser where the
sign-in began: that browser keeps the sign-in in the HttpOnly cookie
`nova_login` (path `/api/login`, ten minutes), and the code is in the `#`
part of the link, so it reaches no server or proxy log. Confirm that every player has an address before enabling this option. Configure
SMTP with TLS for production. Email codes are an additional
check, and email access is also the recovery channel.

## Browser notifications

With an HTTPS public URL, set `NOVA_WEB_PUSH=1` and restart the app. Each
player opts in under **Hilfe & Optionen** on each device. Under
**Benachrichtigungen** the player chooses which kinds of notification arrive;
that choice belongs to the account and holds for all of its devices. On iOS,
open the installed Home Screen app before enabling notifications. The server needs
outbound HTTPS to the browser's push provider. Back up the SQLite volume
to preserve the server's push identity and device subscriptions.

## Hardening that is in place

- The game runs as uid 1000, not root; both containers have a read-only root
  file system, no Linux capabilities (Caddy only `NET_BIND_SERVICE`) and
  `no-new-privileges`.
- Only Caddy has a published port, bound to `127.0.0.1` by default.
- Content-Security-Policy without inline scripts or styles; no foreign sources.
- Passwords hashed with scrypt (N=32768, r=8, p=3) and a random 128-bit salt; session and invitation tokens are random and
  only their SHA-256 is stored; the invitation token travels in the URL
  fragment, so it is never sent to a server or logged.
- Cross-site requests are refused (JSON only, `Origin` must match; a post without `Origin` is refused too, so a script outside the browser sends `Origin: <NOVA_PUBLIC_URL>`).
- Rate limit on login, registration and invitation checks, and 120 game actions and play time reports together per account and minute.

## Admin diagnostics and audit data

The admin panel records administrative reads of invitations, player activity,
player details, stored orders and the audit log itself. Audit entries identify
the account, the operation, the target or search scope, and the outcome. Operator
commands run outside web accounts and are recorded as operator actions. Role
changes record the old and new role. Web moderation requires a reason and can
end sessions, suspend a player indefinitely or for up to 720 hours, or lift a
suspension. Existing sessions stay invalid after a suspension ends.

The event view shows account and game actions, battles and admin actions. An
unexpected HTTP error includes a request ID that can be looked up in both the
event view and server logs. Stored order due times reflect the database. For
lazily settled buildings, research and shipyard orders, a due entry can be normal
until the planet or player state is next persisted.

Active minutes are estimated from clicks and key interactions in the visible
game. Only intervals between received interaction samples up to five minutes
apart are counted. Automatic state polls and a tab left open contribute no
samples. Statistics use UTC days. Activity totals and successful actions cover
today and the six preceding UTC days. The activity view highlights five rejected
logins on an account within an hour or 30 game-action requests within a minute
for manual review.

The server retains the audit log and daily activity data for 30 days and
purges old entries in its hourly cleanup. Collection starts after the update.
Audit entries omit passwords, invitation and session tokens, and raw request
bodies. Anyone with direct access to the database or its backups can read or
change the stored audit data.

## Error log and problem reports

Unexpected server errors (an HTTP 500, a failed fleet arrival, the game
clock, the hourly cleanup, Web Push delivery, a failed password reset mail)
are written to the console as before and also stored in the database. So
are script errors, unhandled rejections and failed API calls in the
browsers of signed-in players (at most 20 a minute and 200 a day per
player; equal errors are counted, not repeated) and the problem reports
players send from „Hilfe & Optionen“ or from an error message (at most 5 an
hour). Before a text is stored, values of secret-looking fields, email
addresses, long tokens and six-digit codes are replaced; request bodies are
never stored. The admin tab „Fehler“ lists them and downloads a ZIP with
`errors.jsonl`, `reports.jsonl` and `audit.jsonl` for a time range (default:
the last 7 days); the file contains player names and its download is
recorded in the audit log. The entries are kept for 30 days like the audit
log. A failing write of the error log shows up in the console as
`Error log write failed`.

### Sending the error log with a problem report

If you run a server and want the developers to look at an error, export the
log yourself and attach it to an issue of this repository
(<https://github.com/nova-imperium-game/nova-imperium/issues>, form
„Error report“). Nothing is sent automatically.

1. Download the ZIP in the admin tab „Fehler“, or run
   `docker compose exec app nova errors export --days 30`.
2. Open the ZIP and read it. **You are responsible for what you upload.** The
   files can contain player names, ids, coordinates and addresses. Remove or
   replace what must not become public before you attach the file; an issue on
   GitHub may be public.
3. Attach the file to the issue and name the version you run.

The login screen's “Login auf diesem Gerät speichern” option makes the session
cookie persistent for the configured session lifetime after authentication.
Without it, the browser receives a session cookie. Signing out or starting a
new login still uses the configured authentication flow.

An administrator can send a server announcement from the corresponding admin
tab. All existing accounts receive it in the game inbox. With Web Push enabled,
subscribed devices receive the announcement text as a browser notification.

Passkeys are available in **Hilfe & Optionen** on HTTPS and localhost. Adding a
passkey requires the current password. A verified passkey can sign in without an
email code. The configured public URL determines the WebAuthn origin and host,
so users must register a new passkey after switching to a different host.
Password recovery revokes the account's registered passkeys.
