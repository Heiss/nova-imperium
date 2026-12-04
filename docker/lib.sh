# Sourced by docker/smoke.sh and docker/upgrade.sh: checks of a file that came
# out of the container (the image has no shell and no sqlite3, #594, #657).

# Opens a database file read-only on this machine with node:sqlite and prints
# "<integrity_check> <user_version>"; nothing when it cannot be opened.
#   dbcheck <file>
dbcheck() {
  node -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1], { readOnly: true });
    console.log(db.prepare("PRAGMA integrity_check").get().integrity_check, db.prepare("PRAGMA user_version").get().user_version);
  ' "$1" 2> /dev/null || true
}

# A check that cannot run is no pass: it is counted, said in the log and, in
# the CI, shown as a warning of the run; the script names the count at its end
# (#657). A script that skips nothing prints "skipped checks: 0".
skips=0
skip() {
  skips=$((skips+1))
  echo "skip  $1"
  [ -z "${GITHUB_ACTIONS:-}" ] || echo "::warning title=Check skipped::$(basename "$0"): $1"
}
skip_summary() {
  echo "skipped checks: $skips"
  if [ "$skips" -gt 0 ] && [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::notice title=Checks skipped::$(basename "$0") skipped $skips check(s), see the warnings above"
  fi
}

# Seconds a start that must be refused may take (#702): a broken image that
# starts anyway would hold the job until GitHub's limit of 6 hours.
RUN_LIMIT="${SMOKE_RUN_LIMIT:-60}"

# Runs the app once with the given options of `docker compose run`, a start
# that must end with an error. Its output is in $refused_out and its exit code
# in $refused_code: 124 when it did not end within RUN_LIMIT seconds (the
# container the stopped client leaves behind is killed).
#   start_refused -e NOVA_DATA_KEY_FILE=/run/secrets/missing
start_refused() {
  refused_code=0
  refused_out="$(timeout "$RUN_LIMIT" docker compose run --rm --no-deps -T "$@" app 2>&1)" || refused_code=$?
  if [ "$refused_code" = 124 ]; then
    docker ps -q --filter label=com.docker.compose.oneoff=True | xargs -r docker kill > /dev/null 2>&1 || true
  fi
}

# Copies a file of the container to a new folder of this machine; prints the
# path of the copy. The file comes out as a tar stream (no `cp` in the image).
#   fetch <container-path>
fetch() {
  fetched="$(mktemp -d)"
  docker compose cp "app:$1" - 2> /dev/null | tar -x -C "$fetched" 2> /dev/null || true
  printf '%s' "$fetched/$(basename "$1")"
}
