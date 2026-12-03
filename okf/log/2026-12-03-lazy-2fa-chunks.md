---
type: log-entry
date: 2026-12-03T15:10
kind: Code
issues: [482, 663]
---

#482, D6 (owner, 2026-11-28): the QR library (`qrcode-generator`) and the browser side of WebAuthn (`@simplewebauthn/browser`) are loaded when they are used, each in a chunk of its own, not with the page. `app.js` is 189,338 B gzip before and 179,952 B after (−9,386 B, −5.0 %); the chunks are `assets/qrcode.js` 7,223 B and `assets/webauthn-library.js` 2,783 B gzip, each with its line in the bundle budget of `budgets.json`. The authenticator box shows the key and the form at once and the QR code when the chunk is there; a passkey call loads the library in parallel with its first request. No new text: a failed chunk load shows as the error of the call, as any failed request does, and without the QR chunk the key for manual entry stays. The budget of `app.js` is lowered to the measured size, as the bundle check demands of a budget that is more than 2 % too high (the ratchet only falls); the question of raising it (#663) is moot.
