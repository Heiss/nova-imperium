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

# Copies a file of the container to a new folder of this machine; prints the
# path of the copy. The file comes out as a tar stream (no `cp` in the image).
#   fetch <container-path>
fetch() {
  fetched="$(mktemp -d)"
  docker compose cp "app:$1" - 2> /dev/null | tar -x -C "$fetched" 2> /dev/null || true
  printf '%s' "$fetched/$(basename "$1")"
}
