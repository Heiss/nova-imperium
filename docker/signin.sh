# Sourced by docker/smoke.sh and docker/upgrade.sh: a sign-in with the
# password and, while the mail code is on (the default since #401, 94b), the
# code from the mail in Mailpit. The sign-in waits in the cookie `nova_login`
# (129a), kept here in a cookie file. Prints the last answer of the server.
# With SIGNIN_JAR set, the cookies of the session stay in that file (the caller
# removes it), for a call that needs the session.
#   signin <name> <password> <game-url> <mailpit-url>
signin() {
  jar="${SIGNIN_JAR:-$(mktemp)}"
  curl -s -X DELETE "$4/api/v1/messages" > /dev/null || true
  reply="$(curl -s -c "$jar" -b "$jar" -X POST -H 'content-type: application/json' -H "origin: $3" \
    -d "{\"name\":\"$1\",\"password\":\"$2\"}" "$3/api/login")"
  case "$reply" in
    *'"code":true'*) ;;
    *) [ -n "${SIGNIN_JAR:-}" ] || rm -f "$jar"; printf '%s' "$reply"; return 0 ;;
  esac
  code=''
  i=0
  # The mail goes in the background; the only mail is ours (deleted above).
  while [ -z "$code" ] && [ $i -lt 15 ]; do
    code="$(curl -s "$4/api/v1/messages" | grep -o 'Anmeldecode lautet [0-9]\{6\}' | head -n 1 | grep -o '[0-9]\{6\}' || true)"
    [ -n "$code" ] || { i=$((i+1)); sleep 1; }
  done
  curl -s -c "$jar" -b "$jar" -X POST -H 'content-type: application/json' -H "origin: $3" \
    -d "{\"code\":\"$code\"}" "$3/api/login/code"
  [ -n "${SIGNIN_JAR:-}" ] || rm -f "$jar"
}

# The code of an authenticator app (RFC 6238: SHA-1, 6 digits, 30 seconds) for
# the time step now plus `offset` (the server takes one step early or late).
# Needs node on the machine that runs the script (#657).
#   totp <base32-secret> <offset>
totp() {
  node -e '
    const crypto = require("node:crypto");
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0, value = 0;
    const key = [];
    for (const letter of process.argv[1]) {
      value = (value << 5) | alphabet.indexOf(letter);
      bits += 5;
      if (bits >= 8) { key.push((value >>> (bits - 8)) & 255); bits -= 8; value &= (1 << bits) - 1; }
    }
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + Number(process.argv[2])));
    const mac = crypto.createHmac("sha1", Buffer.from(key)).update(message).digest();
    const at = mac[mac.length - 1] & 15;
    console.log(String((mac.readUInt32BE(at) & 0x7fffffff) % 1000000).padStart(6, "0"));
  ' "$1" "$2"
}

# A sign-in of an account with an authenticator app: the password, then the
# code of the app. Prints the last answer of the server.
#   app_login <name> <password> <base32-secret> <step-offset> <game-url>
app_login() {
  jar="$(mktemp)"
  first="$(curl -s -c "$jar" -b "$jar" -X POST -H 'content-type: application/json' -H "origin: $5" \
    -d "{\"name\":\"$1\",\"password\":\"$2\"}" "$5/api/login")"
  case "$first" in
    *'"app":true'*) ;;
    *) rm -f "$jar"; printf '%s' "$first"; return 0 ;;
  esac
  curl -s -c "$jar" -b "$jar" -X POST -H 'content-type: application/json' -H "origin: $5" \
    -d "{\"code\":\"$(totp "$3" "$4")\"}" "$5/api/login/code"
  rm -f "$jar"
}
