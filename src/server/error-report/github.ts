// The calls of the GitHub App for error reports (#549): the device flow of
// the admin who connects it once (owner, 2026-12-01: the client ID only, no
// client secret and no callback URL), and the issues of the repository of
// the game.
// The fetch is passed in, so the tests talk to a fake GitHub. No token is
// ever part of an error this module throws.
import { REPORT_REPO } from './text.ts';

/** The tokens of a connection; the times in ms since the epoch, null when they do not expire. */
export interface Tokens {
  access: string;
  expires: number | null;
  refresh: string | null;
}

/** The code the admin types on GitHub, and what the server asks GitHub with. */
export interface DeviceCode {
  /** The server's code for the polls; never shown. */
  device: string;
  /** The code the admin types, e.g. „WDJB-MJHT“. */
  user: string;
  /** Where the admin types it. */
  url: string;
  /** Seconds the codes are valid. */
  expiresIn: number;
  /** The seconds GitHub wants between two polls. */
  interval: number;
}

/** The answer of a poll: the tokens, or that the admin has not typed the code yet. */
export type Poll = Tokens | 'pending' | 'slower';

/** The calls the reports make. */
export interface GithubApi {
  /** A new pair of codes for the admin who connects the App. */
  start(): Promise<DeviceCode>;
  /** Whether the admin typed the code: the tokens, or wait. */
  poll(device: string): Promise<Poll>;
  /** New tokens for the refresh token. */
  refresh(refresh: string): Promise<Tokens>;
  /** The number of the open or closed issue of the fingerprint, or null. */
  find(token: string, fingerprint: string): Promise<number | null>;
  /** A new issue; its number. */
  create(token: string, title: string, body: string): Promise<number>;
  comment(token: string, issue: number, body: string): Promise<void>;
}

/** A refusal of GitHub, with its status only. */
export class GithubError extends Error {
  status: number;
  constructor(status: number, what: string) {
    super(`GitHub: ${what} failed with status ${status}`);
    this.name = 'GithubError';
    this.status = status;
  }
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface Endpoints {
  web: string;
  api: string;
}

export const GITHUB: Endpoints = {
  web: 'https://github.com',
  api: 'https://api.github.com',
};

type Json = Record<string, unknown>;

type Call = (what: string, url: string, init: RequestInit) => Promise<Json>;

/** A call of GitHub: its JSON, or a GithubError with the status of a refusal. */
const caller =
  (fetcher: Fetch): Call =>
  async (what, url, init) => {
    const res = await fetcher(url, init);
    if (!res.ok) throw new GithubError(res.status, what);
    return (await res.json()) as Json;
  };

const FORM = {
  accept: 'application/json',
  'content-type': 'application/json',
  'user-agent': 'nova-imperium',
};

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

/** The tokens of an answer of GitHub's token endpoint, or null for its `error`. */
function tokensOf(j: Json, now: () => number): Tokens | null {
  if (typeof j.access_token !== 'string') return null;
  return {
    access: j.access_token,
    expires:
      typeof j.expires_in === 'number' ? now() + j.expires_in * 1000 : null,
    refresh: typeof j.refresh_token === 'string' ? j.refresh_token : null,
  };
}

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && v > 0 ? v : fallback;

/** The device flow of the App with its client ID: the codes, the polls and the renewal. */
function device(
  call: Call,
  web: string,
  clientId: string,
  now: () => number,
): Pick<GithubApi, 'start' | 'poll' | 'refresh'> {
  const post = (what: string, path: string, body: Json) =>
    call(what, `${web}${path}`, {
      method: 'POST',
      headers: FORM,
      body: JSON.stringify({ client_id: clientId, ...body }),
    });
  return {
    async start() {
      const j = await post('the connection', '/login/device/code', {});
      if (typeof j.device_code !== 'string' || typeof j.user_code !== 'string')
        throw new GithubError(502, 'the connection');
      return {
        device: j.device_code,
        user: j.user_code,
        url:
          typeof j.verification_uri === 'string'
            ? j.verification_uri
            : `${web}/login/device`,
        expiresIn: num(j.expires_in, 900),
        interval: num(j.interval, 5),
      };
    },
    async poll(code) {
      const j = await post('the connection', '/login/oauth/access_token', {
        device_code: code,
        grant_type: DEVICE_GRANT,
      });
      // GitHub answers a poll with 200: the tokens, or an `error`.
      if (j.error === 'authorization_pending') return 'pending';
      if (j.error === 'slow_down') return 'slower';
      return tokensOf(j, now) ?? fail400('the connection');
    },
    async refresh(token) {
      const j = await post('the renewal', '/login/oauth/access_token', {
        grant_type: 'refresh_token',
        refresh_token: token,
      });
      return tokensOf(j, now) ?? fail400('the renewal');
    },
  };
}

/** A refused code or token: GitHub's `error` as a refusal with status 400. */
const fail400 = (what: string): never => {
  throw new GithubError(400, what);
};

/** A call of the REST API with the token: a GET, or a POST of `body`. */
const restOf =
  (call: Call, apiUrl: string) =>
  (what: string, token: string, path: string, body?: Json) =>
    call(what, `${apiUrl}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'nova-imperium',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

/** The issues of the repository of the game. */
function issues(
  call: Call,
  apiUrl: string,
): Pick<GithubApi, 'find' | 'create' | 'comment'> {
  const api = restOf(call, apiUrl);
  return {
    async find(token, fingerprint) {
      // Without the label (owner, 2026-12-01): the token of an admin of
      // another instance may not set labels; a workflow of the repository
      // sets it.
      const q = `repo:${REPORT_REPO} is:issue "${fingerprint}" in:body`;
      const j = await api(
        'the search',
        token,
        `/search/issues?q=${encodeURIComponent(q)}`,
      );
      const items = Array.isArray(j.items) ? (j.items as Json[]) : [];
      const hit = items.find((i) => typeof i.number === 'number');
      return hit ? (hit.number as number) : null;
    },
    async create(token, title, body) {
      const j = await api(
        'the new issue',
        token,
        `/repos/${REPORT_REPO}/issues`,
        { title, body },
      );
      if (typeof j.number !== 'number')
        throw new GithubError(502, 'the new issue');
      return j.number;
    },
    async comment(token, issue, body) {
      await api(
        'the comment',
        token,
        `/repos/${REPORT_REPO}/issues/${issue}/comments`,
        { body },
      );
    },
  };
}

/** The client of the App with its client ID, through `fetch`; another GitHub for the E2E tests. */
export function githubApi(
  clientId: string,
  fetcher: Fetch,
  now: () => number,
  at: Endpoints = GITHUB,
): GithubApi {
  const call = caller(fetcher);
  return {
    ...device(call, at.web, clientId, now),
    ...issues(call, at.api),
  };
}
