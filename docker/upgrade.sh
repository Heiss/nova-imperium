#!/bin/sh
# Upgrade test as on the server: the last release writes data, then the image
# under test starts on the same volume. The player and the admin right must
# survive, a migration must leave a backup of the old schema version, and the
# database must record the ID of every migration of the image as run.
#   docker/upgrade.sh before [game-url] [mailpit-url]   with the last release running
#   docker/upgrade.sh after  [game-url] [mailpit-url]   with the new image running
set -eu
step="$1"
GAME="${2:-http://localhost:8080}"
MAIL="${3:-http://localhost:8025}"
who=upgrade
pass=upgrade-test-passphrase
state=upgrade-from.txt
planet=upgrade-from-planet.json
fail=0
ok() { echo "ok    $1"; }
bad() { echo "FAIL  $1"; fail=1; }
status() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@" || true; }
. "$(dirname "$0")/signin.sh"
# The last release still has a shell and node -e; the image under test has
# neither (#594): `nova stats` and `nova migrations status` serve there.
schema() {
  docker compose exec -T app node -e \
    "const D=require('better-sqlite3');const d=new D('/data/nova.sqlite',{readonly:true});console.log(d.pragma('user_version',{simple:true}))"
}
# The schema version of the database in the image under test.
schema_now() {
  docker compose exec -T app nova stats | sed -n 's/^schema: //p'
}
# How many migrations the image under test has, none of them pending.
expected() {
  docker compose exec -T app nova migrations status | sed -n 's/^\([0-9]*\) applied, 0 pending$/\1/p'
}
i=0
until [ "$(status "$GAME/healthz")" = "200" ] || [ $i -ge 60 ]; do i=$((i+1)); sleep 2; done
[ "$(status "$GAME/healthz")" = "200" ] && ok "game answers" || bad "game does not answer"

if [ "$step" = before ]; then
  link="$(docker compose exec -T app nova invite "$who@example.org" | grep '#invite=')"
  token="${link##*#invite=}"
  reg="$(curl -s -X POST -H 'content-type: application/json' -H "origin: $GAME" \
    -d "{\"token\":\"$token\",\"name\":\"$who\",\"password\":\"$pass\",\"gal\":1}" "$GAME/api/register")"
  case "$reg" in *'"ok":true'*) ok "registered with the last release" ;; *) bad "registration: $reg" ;; esac
  # What the planet was at the registration: the check of the views compares
  # it with the screen after the upgrade (e2e-upgrade/views.check.ts, #653).
  printf '%s' "$reg" | node -e 'const text=require("fs").readFileSync(0,"utf8");const home=JSON.parse(text).state.planet;console.log(JSON.stringify({name:home.name,position:"["+[home.g,home.s,home.p].join(":")+"]",resources:[home.res.m,home.res.c,home.res.d]}))' > "$planet" || bad "no planet in the registration answer"
  docker compose exec -T app nova admin "$who" > /dev/null && ok "made admin" || bad "admin command"
  schema > "$state"
  echo "schema version of the last release: $(cat "$state")"
  # The volume was seeded by the code of a release (scripts/upgrade-seed.ts):
  # the image that runs on it must be at the schema of that seed.
  if [ -n "${UPGRADE_SEED_SCHEMA_FILE:-}" ]; then
    seeded="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).schema)' "$UPGRADE_SEED_SCHEMA_FILE")"
    [ "$seeded" = "$(cat "$state")" ] && ok "the seed and the last release are at schema version $seeded" ||
      bad "the seed is at schema version $seeded, the last release at $(cat "$state")"
  fi
else
  from="$(cat "$state")"
  to="$(schema_now)"
  want="$(expected || true)"
  echo "schema version: $from -> $to (image: $want)"
  login="$(signin "$who" "$pass" "$GAME" "$MAIL")"
  case "$login" in *'"admin":true'*) ok "player and admin right survive the upgrade" ;; *) bad "login after the upgrade: $login" ;; esac
  if [ -z "$want" ] || [ "$to" -ne "$want" ]; then
    bad "schema version $to, the image expects $want"
  elif [ "$to" -lt "$from" ]; then
    bad "schema version went down"
  elif [ "$to" -gt "$from" ]; then
    # The image has no `test`: the file comes out as a tar stream.
    docker compose cp "app:/data/nova.sqlite.v$from.bak" - 2> /dev/null | tar -t | grep -q "nova.sqlite.v$from.bak" &&
      ok "backup of schema version $from kept" || bad "no backup of schema version $from"
  else
    ok "same schema version, nothing to migrate"
  fi
  # `expected` answers only while no migration is pending: the database
  # recorded every migration of the image as run (#213).
  if [ -n "$want" ] && [ "$want" -eq "$to" ]; then
    ok "every migration of the image recorded as run"
  else
    bad "migrations pending or unknown: $(docker compose exec -T app nova migrations status || true)"
  fi
fi
exit $fail
