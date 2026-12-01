// Settings of the servers under test. The data folders are new for every run.
import { tmpdir } from 'node:os';
import path from 'node:path';

// Three ports next to each other. `E2E_PORT` moves them, so two runs on one
// machine (builders working side by side) do not take each other's server
// (#301): the game on it, the mail server one below, the mail sink two below.
const OWN_PORT = Number(process.env.E2E_PORT);
const MOVED = Number.isInteger(OWN_PORT) && OWN_PORT > 1024;
export const E2E_PORT = MOVED ? OWN_PORT : 8099;
export const E2E_DATA = path.join(
  tmpdir(),
  `nova-e2e-${process.env.E2E_RUN ?? 'run'}`,
);

// What the helpers hand out in a run (e2e/ledger.ts, #302), next to the data
// folder; the start of a server removes it with the data.
export const E2E_LEDGER = `${E2E_DATA}-ledger.jsonl`;

// The universe of the servers under test, set when a server starts: one
// system of its own for every test needs more than the 100 of the default
// (2 galaxies of 50 systems; #302, e2e/ledger.ts). Galaxy 1 stays for the
// random home planets of registration, the others hold the areas of the
// tests: 8 galaxies of 124 areas of 4 systems each.
export const E2E_UNIVERSE = { galaxies: 9, systems: 499 };

// The fake GitHub of the error reports (#549, e2e/github.ts): three below
// the game, its requests in a file next to the data folder. Only the first
// server talks to it.
const E2E_GITHUB_PORT = MOVED ? E2E_PORT - 3 : 8027;
export const E2E_GITHUB_LOG = `${E2E_DATA}-github.jsonl`;
const E2E_GITHUB_URL = `http://127.0.0.1:${E2E_GITHUB_PORT}`;
const GITHUB_ENV = {
  GITHUB_APP_CLIENT_ID: 'Iv1.e2e',
  NOVA_GITHUB_API_URL: E2E_GITHUB_URL,
  NOVA_GITHUB_WEB_URL: E2E_GITHUB_URL,
  E2E_GITHUB_PORT: String(E2E_GITHUB_PORT),
  E2E_GITHUB_LOG,
};

export const E2E_ENV: Record<string, string> = {
  E2E_UNIVERSE_JSON: JSON.stringify(E2E_UNIVERSE),
  NOVA_PUBLIC_URL: `http://localhost:${E2E_PORT}`,
  NOVA_PORT: String(E2E_PORT),
  NOVA_HOST: '127.0.0.1',
  NOVA_DATA_DIR: E2E_DATA,
  // All tests come from one address; the limit itself is tested in
  // src/server/http/app.test.ts.
  NOVA_RATE_LIMIT_ATTEMPTS: '1000',
  // This server has no SMTP; the mail code, on by default (94b, #401), is
  // tested on the mail server below.
  NOVA_EMAIL_LOGIN_CODES: '0',
  ...GITHUB_ENV,
};

// The second server, for the mails (#68): its normal SMTP settings send to
// the mail sink of e2e/mail.ts, which its start runs on 127.0.0.1, and a
// login needs the code from the mail. It has its own universe, so a new
// round started there resets no planet of the other tests.
const E2E_MAIL_PORT = E2E_PORT - 1;
const E2E_SMTP_PORT = MOVED ? E2E_PORT - 2 : 8025;
export const E2E_MAIL_URL = `http://localhost:${E2E_MAIL_PORT}`;
export const E2E_MAILBOX = `${E2E_DATA}-mailbox.jsonl`;

export const E2E_MAIL_ENV: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(E2E_ENV).filter(([k]) => !Object.hasOwn(GITHUB_ENV, k)),
  ),
  NOVA_PUBLIC_URL: E2E_MAIL_URL,
  NOVA_PORT: String(E2E_MAIL_PORT),
  NOVA_DATA_DIR: `${E2E_DATA}-mail`,
  NOVA_EMAIL_LOGIN_CODES: '1',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(E2E_SMTP_PORT),
  SMTP_TLS: 'false',
  MAIL_FROM: 'nova@example.org',
  E2E_MAILBOX,
};
