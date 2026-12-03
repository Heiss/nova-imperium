#!/bin/sh
# Smoke test of the running demo stack (compose.yaml + compose.demo.yaml):
# headers through Caddy, invitation by mail, registration, data after a restart,
# maintenance by command and the maintenance page when the game is down; in the
# image without a shell and without /usr/share/zoneinfo (#657): the time zone
# and Intl, the secrets sealed with NOVA_DATA_KEY_FILE (TOTP) over a restart, a
# missing or wrong key file, the operator commands `nova backup` and
# `nova errors|audit export`, and a restore from a backup.
# Needs node on the machine that runs it (the code of an authenticator app,
# a look into a copied database).
#
# DESTRUCTIVE: the script plants and deletes files in /data/backups and rolls
# nova.sqlite back to a backup (the restore check), so it belongs to the demo
# stack and the CI only, never to a stack that holds real data.
#   docker/smoke.sh [game-url] [mailpit-url]
set -eu
GAME="${1:-http://localhost:8080}"
MAIL="${2:-http://localhost:8025}"
fail=0
# Unique per run, so the test also runs against a stack that has data.
run="$(date +%s)"
who="smoke$run"
ok() { echo "ok    $1"; }
bad() { echo "FAIL  $1"; fail=1; }
check() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1: expected $2, got $3"; fi; }
status() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@" || true; }
. "$(dirname "$0")/signin.sh"
. "$(dirname "$0")/lib.sh"
NODE=/usr/local/bin/node
command -v node > /dev/null || { echo "FAIL  node is needed on this machine (authenticator codes, database check)"; exit 1; }
command -v timeout > /dev/null || { echo "FAIL  timeout is needed on this machine (the refused starts)"; exit 1; }

i=0
until [ "$(status "$GAME/healthz")" = "200" ] || [ $i -ge 60 ]; do i=$((i+1)); sleep 2; done
check "game answers through Caddy" 200 "$(status "$GAME/")"
check "health check" 200 "$(status "$GAME/healthz")"
headers="$(curl -sI --max-time 10 "$GAME/" | tr -d '\r' | tr '[:upper:]' '[:lower:]')"
case "$headers" in *"content-security-policy: default-src 'none'; script-src 'self'"*) ok "strict CSP" ;; *) bad "CSP missing" ;; esac
case "$headers" in *"x-frame-options: deny"*) ok "frame protection" ;; *) bad "X-Frame-Options missing" ;; esac
case "$headers" in *"server: "*|*"via: "*) bad "Server or Via header shown" ;; *) ok "no Server or Via header" ;; esac
check "cross-site post refused" 403 "$(status -X POST -H 'content-type: text/plain' -d x "$GAME/api/login")"
check "post without Origin refused" 403 "$(status -X POST -H 'content-type: application/json' -d '{}' "$GAME/api/login")"

# The data folder belongs to the user of the game, not root.
check "game runs as uid 1000" 1000 "$(docker compose exec -T app nova whoami)"

# The night protection computes in Europe/Berlin (src/core/night-protection.ts)
# and the image has no /usr/share/zoneinfo: the data come with the node binary.
berlin="$(docker compose exec -T app $NODE -e '
  const offset = (day) => new Intl.DateTimeFormat("en", { timeZone: "Europe/Berlin", timeZoneName: "longOffset" })
    .formatToParts(new Date(day)).find((part) => part.type === "timeZoneName").value;
  const german = (day) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(day));
  const summer = "2026-07-01T12:00:00Z", winter = "2026-01-15T12:00:00Z";
  console.log([offset(summer), offset(winter), german(summer), german(winter)].join("|"));
' 2> /dev/null || true)"
check "Intl: Europe/Berlin in summer and winter, German names" "GMT+02:00|GMT+01:00|Juli um 14:00|Januar um 13:00" "$berlin"
zone="$(docker compose run --rm --no-deps -T -e TZ=Europe/Berlin --entrypoint $NODE app -e '
  const offset = (day) => new Date(day).getTimezoneOffset();
  console.log(offset("2026-07-01T12:00:00Z") + "|" + offset("2026-01-15T12:00:00Z"));
' 2> /dev/null || true)"
check "TZ=Europe/Berlin takes effect" "-120|-60" "$zone"

# Invitation through the operator command; the mail lands in Mailpit.
curl -s -X DELETE "$MAIL/api/v1/messages" > /dev/null || true
link="$(docker compose exec -T app nova invite "$who@example.org" | grep '#invite=')"
[ -n "$link" ] && ok "invitation created" || bad "no invitation link"
i=0
until curl -s "$MAIL/api/v1/messages" | grep -q "$who@example.org" || [ $i -ge 15 ]; do i=$((i+1)); sleep 1; done
curl -s "$MAIL/api/v1/messages" | grep -q 'Einladung zu Nova Imperium' && ok "invitation mail sent" || bad "no invitation mail"

token="${link##*#invite=}"
reg="$(curl -s -X POST -H 'content-type: application/json' -H "origin: $GAME" \
  -d "{\"token\":\"$token\",\"name\":\"$who\",\"password\":\"smoke-test-passphrase\",\"gal\":1}" "$GAME/api/register")"
case "$reg" in *'"ok":true'*) ok "registered with the invitation" ;; *) bad "registration: $reg" ;; esac
docker compose exec -T app nova admin "$who" > /dev/null && ok "made admin through the CLI" || bad "admin command"

# The TOTP secret is sealed with the key of NOVA_DATA_KEY_FILE (#620, #632):
# the player sets up an authenticator app and signs in with its code, also after
# a restart, which opens the sealed secret again. The confirmation takes the code
# of the step before, the first sign-in the one of this step and the one after
# the restart the one of the next step: the server takes one step early or
# late, and a step that signed in once is not taken again.
jar="$(mktemp)"
SIGNIN_JAR="$jar" signin "$who" smoke-test-passphrase "$GAME" "$MAIL" > /dev/null
setup="$(curl -s -b "$jar" -c "$jar" -X POST -H 'content-type: application/json' -H "origin: $GAME" -d '{}' "$GAME/api/totp/setup")"
secret="$(printf '%s' "$setup" | sed -n 's/.*"secret":"\([A-Z2-7]*\)".*/\1/p')"
[ -n "$secret" ] && ok "authenticator app set up" || bad "authenticator setup: $setup"
confirm="$(curl -s -b "$jar" -c "$jar" -X POST -H 'content-type: application/json' -H "origin: $GAME" -d "{\"code\":\"$(totp "$secret" -1)\"}" "$GAME/api/totp/confirm")"
case "$confirm" in *'"ok":true'*) ok "authenticator app confirmed" ;; *) bad "authenticator confirm: $confirm" ;; esac
rm -f "$jar"
login="$(app_login "$who" smoke-test-passphrase "$secret" 0 "$GAME")"
case "$login" in *'"admin":true'*) ok "sign-in with the code of the app" ;; *) bad "sign-in with the app: $login" ;; esac

# The VAPID key of web push is sealed with the same key (#620): `nova push key`
# makes it as the server would and prints the public one; the demo stack cannot
# ask the server (web push needs an HTTPS address), the operator command can.
vapid="$(docker compose exec -T app nova push key || true)"
if printf '%s' "$vapid" | grep -Eq '^[A-Za-z0-9_-]{80,}$'; then ok "push key made"; else bad "push key: $vapid"; fi

# The SQLite database survives a restart of the whole stack.
docker compose restart app > /dev/null
i=0
until [ "$(status "$GAME/healthz")" = "200" ] || [ $i -ge 30 ]; do i=$((i+1)); sleep 2; done
login="$(app_login "$who" smoke-test-passphrase "$secret" 1 "$GAME")"
case "$login" in *'"admin":true'*) ok "player, admin right and sealed secret survive a restart" ;; *) bad "login after restart: $login" ;; esac

check "the push key stays the same after the restart (sealed with the key file)" "$vapid" "$(docker compose exec -T app nova push key || true)"

# The operator commands in the image (#657): the backup, and the two exports.
players="$(docker compose exec -T app nova stats | sed -n 's/^players: //p')"
schema="$(docker compose exec -T app nova stats | sed -n 's/^schema: //p')"
if made="$(docker compose exec -T app nova backup)"; then ok "nova backup"; else bad "nova backup: $made"; fi
target="$(printf '%s\n' "$made" | sed -n 's/^Backup written: //p')"
case "$target" in /data/backups/nova-*.sqlite) ok "backup under /data/backups" ;; *) bad "backup path: $made" ;; esac
for what in backups "backup bytes"; do
  number="$(printf '%s\n' "$made" | sed -n "s/^$what: //p")"
  case "$number" in ''|*[!0-9]*|0) bad "nova backup names no number for \"$what\": $made" ;; *) ok "nova backup names $what: $number" ;; esac
done
mode="$(docker compose cp "app:$target" - 2> /dev/null | tar -tv | cut -c1-10 || true)"
check "backup mode 0600" "-rw-------" "$mode"
copy="$(fetch "$target")"
check "backup opens read-only: integrity_check ok, user_version as the database" "ok $schema" "$(dbcheck "$copy")"
# A second backup in the same second is refused with exit code 1 and writes
# nothing. The clock cannot be held still from here, so the files of the next
# 20 seconds are made first: a small database each (SQLite takes an empty file
# as a target and refuses another that is not a database differently), made
# inside the container as its user in the folder of the backups. The call that
# follows meets one of them. They are removed again (a real backup of the stack
# is far above 64 kB), and no backup may have come of the refused call.
nonempty() {
  docker compose exec -T app $NODE -e '
    const fs = require("node:fs");
    const folder = "/data/backups";
    const real = (name) => fs.statSync(folder + "/" + name).size >= 65536;
    console.log(!fs.existsSync(folder) ? 0 : fs.readdirSync(folder).filter(real).length);
  '
}
before="$(nonempty)"
docker compose exec -T app $NODE -e '
  const fs = require("node:fs");
  const Database = require("better-sqlite3");
  const folder = "/data/backups";
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  new Database(folder + "/planted.tmp").exec("CREATE TABLE planted (x)");
  for (let second = -1; second < 20; second++) {
    try { fs.copyFileSync(folder + "/planted.tmp", folder + "/nova-" + stamp(Date.now() + second * 1000) + ".sqlite", fs.constants.COPYFILE_EXCL); } catch {}
  }
  fs.rmSync(folder + "/planted.tmp");
' > /dev/null
code=0
again="$(docker compose exec -T app nova backup 2>&1)" || code=$?
check "a second backup in the same second is refused with exit code 1" 1 "$code"
case "$again" in *"A backup of this second exists"*) ok "the refusal names the backup of this second" ;; *) bad "refusal text: $again" ;; esac
check "the refused second wrote no backup" "$before" "$(nonempty)"
docker compose exec -T app $NODE -e '
  const fs = require("node:fs");
  const folder = "/data/backups";
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    if (fs.statSync(folder + "/" + name).size < 65536) fs.rmSync(folder + "/" + name);
  }
' > /dev/null
for what in "errors export" "audit export"; do
  if made="$(docker compose exec -T app nova $what)"; then ok "nova $what"; else bad "nova $what: $made"; fi
  written="$(printf '%s\n' "$made" | sed -n 's/^Export written: //p')"
  listing="$(docker compose cp app:/data/exports - 2> /dev/null | tar -t || true)"
  case "$written" in
    /data/exports/*) case "$listing" in *"$(basename "$written")"*) ok "nova $what writes a file" ;; *) bad "nova $what: no file $written in $listing" ;; esac ;;
    *) bad "nova $what names no file: $made" ;;
  esac
done

# A restore is a file copy (docs/operations.md): the data of the time of the
# backup are there again, a player made since is gone. The copy runs in the
# image itself (uid 1000, the volume of the stack).
later="${who}b"
link="$(docker compose exec -T app nova invite "$later@example.org" | grep '#invite=')"
reg="$(curl -s -X POST -H 'content-type: application/json' -H "origin: $GAME" \
  -d "{\"token\":\"${link##*#invite=}\",\"name\":\"$later\",\"password\":\"smoke-test-passphrase\",\"gal\":1}" "$GAME/api/register")"
case "$reg" in *'"ok":true'*) ok "a player made after the backup" ;; *) bad "second registration: $reg" ;; esac
check "one more player than at the backup" $((players + 1)) "$(docker compose exec -T app nova stats | sed -n 's/^players: //p')"
docker compose stop app > /dev/null
docker compose run --rm --no-deps -T --entrypoint $NODE app -e '
  const fs = require("node:fs");
  fs.copyFileSync(process.argv[1], "/data/nova.sqlite");
  fs.rmSync("/data/nova.sqlite-wal", { force: true });
  fs.rmSync("/data/nova.sqlite-shm", { force: true });
' "$target" > /dev/null 2>&1 && ok "backup put in place of nova.sqlite" || bad "restore: the copy failed"
docker compose start app > /dev/null
i=0
until [ "$(status "$GAME/healthz")" = "200" ] || [ $i -ge 30 ]; do i=$((i+1)); sleep 2; done
check "restore: the data of the time of the backup" "$players" "$(docker compose exec -T app nova stats | sed -n 's/^players: //p')"

# Maintenance by the operator: players get 503 „Wartung“, the health check stays good.
docker compose exec -T app nova maintenance on > /dev/null
check "maintenance keeps players out" 503 "$(status "$GAME/api/state")"
maint="$(curl -s -D - --max-time 10 "$GAME/api/state" | tr -d '\r' | tr '[:upper:]' '[:lower:]')"
case "$maint" in *"nova-maintenance: planned"*) ok "maintenance header" ;; *) bad "no maintenance header" ;; esac
check "health check during maintenance" 200 "$(status "$GAME/healthz")"
docker compose exec -T app nova maintenance off > /dev/null
check "maintenance off" 401 "$(status "$GAME/api/state")"

# The game is down: Caddy answers with its maintenance page, not 502.
docker compose stop app > /dev/null
check "maintenance page while the game is down" 503 "$(status "$GAME/")"
down="$(curl -s -D - --max-time 10 "$GAME/" | tr -d '\r')"
case "$down" in *"Nova Imperium ist gerade nicht erreichbar"*) ok "maintenance page text" ;; *) bad "maintenance page missing" ;; esac
case "$(printf '%s' "$down" | tr '[:upper:]' '[:lower:]')" in
  *"content-security-policy: default-src 'none'"*) ok "maintenance page with CSP" ;;
  *) bad "maintenance page without CSP" ;;
esac

# A missing or a wrong key file stops the start with a message (#632, #657), and
# the sealed secrets stay as they are: the next start with the right key is the
# check below. The key is the secret file of the stack; the other one is made
# here.
# A start that does not end within RUN_LIMIT seconds counts as a failure, not as
# a hang of the job (start_refused of lib.sh).
start_refused -e NOVA_DATA_KEY_FILE=/run/secrets/missing
case "$refused_code" in
  0) bad "the server started without its key file" ;;
  124) bad "the start without a key file did not end within $RUN_LIMIT s: the server started" ;;
  *) case "$refused_out" in *"NOVA_DATA_KEY_FILE: cannot read /run/secrets/missing"*) ok "a missing key file stops the start with a message" ;; *) bad "missing key file: $refused_out" ;; esac ;;
esac
other="$(head -c 32 /dev/urandom | base64)"
start_refused -e NOVA_DATA_KEY_FILE= -e NOVA_DATA_KEY="$other"
case "$refused_code" in
  0) bad "the server started with a wrong key" ;;
  124) bad "the start with a wrong key did not end within $RUN_LIMIT s: the server started" ;;
  *) case "$refused_out" in *"wrong or a new key file"*) ok "a wrong key stops the start with a message" ;; *) bad "wrong key: $refused_out" ;; esac ;;
esac

docker compose start app > /dev/null
i=0
until [ "$(status "$GAME/healthz")" = "200" ] || [ $i -ge 30 ]; do i=$((i+1)); sleep 2; done
check "game back after the stop" 200 "$(status "$GAME/healthz")"
# The restore brought back the last step that signed in (the one after the
# restart): its next step is taken once the clock has reached it, so one retry
# after a step of 30 seconds.
login="$(app_login "$who" smoke-test-passphrase "$secret" 1 "$GAME")"
case "$login" in *'"admin":true'*) ;; *) sleep 31; login="$(app_login "$who" smoke-test-passphrase "$secret" 1 "$GAME")" ;; esac
case "$login" in *'"admin":true'*) ok "the right key opens the sealed secret again after the refused starts" ;; *) bad "sign-in after the refused starts: $login" ;; esac

skip_summary
exit $fail
