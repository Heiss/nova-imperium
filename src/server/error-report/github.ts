// The calls of the GitHub App for error reports (#549): the OAuth of the
// admin who connects it once, and the issues of the repository of the game.
// The fetch is passed in, so the tests talk to a fake GitHub. No token is
// ever part of an error this module throws.
import { REPORT_LABEL, REPORT_REPO } from './text.ts';

/** The tokens of a connection; the times in ms since the epoch, null when they do not expire. */
export interface Tokens {
  access: string;
  expires: number | null;
  refresh: string | null;
}

/** The calls the reports make. */
export interface GithubApi {
  /** Where the admin's browser goes to connect the App. */
  authorizeUrl(state: string): string;
  /** The tokens for the code GitHub sent back. */
  exchange(code: string): Promise<Tokens>;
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

interface Endpoints {
  web: string;
  api: string;
}

const GITHUB: Endpoints = {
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

/** The OAuth of the App: the way to GitHub and the tokens. */
function oauth(
  call: Call,
  web: string,
  client: { id: string; secret: string },
  now: () => number,
): Pick<GithubApi, 'authorizeUrl' | 'exchange' | 'refresh'> {
  const tokens = async (
    what: string,
    form: Record<string, string>,
  ): Promise<Tokens> => {
    const j = await call(what, `${web}/login/oauth/access_token`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'user-agent': 'nova-imperium',
      },
      body: JSON.stringify({
        client_id: client.id,
        client_secret: client.secret,
        ...form,
      }),
    });
    // GitHub answers a refused code with 200 and an `error`.
    if (typeof j.access_token !== 'string') throw new GithubError(400, what);
    return {
      access: j.access_token,
      expires:
        typeof j.expires_in === 'number' ? now() + j.expires_in * 1000 : null,
      refresh: typeof j.refresh_token === 'string' ? j.refresh_token : null,
    };
  };
  return {
    authorizeUrl: (state) =>
      `${web}/login/oauth/authorize?client_id=${encodeURIComponent(client.id)}&state=${encodeURIComponent(state)}`,
    exchange: (code) => tokens('the connection', { code }),
    refresh: (refresh) =>
      tokens('the renewal', {
        grant_type: 'refresh_token',
        refresh_token: refresh,
      }),
  };
}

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
      const q = `repo:${REPORT_REPO} is:issue label:${REPORT_LABEL} "${fingerprint}" in:body`;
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
        {
          title,
          body,
          labels: [REPORT_LABEL],
        },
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

/** The client of the App with its client ID and secret, through `fetch`. */
export function githubApi(
  clientId: string,
  clientSecret: string,
  fetcher: Fetch,
  now: () => number,
  at: Endpoints = GITHUB,
): GithubApi {
  const call = caller(fetcher);
  return {
    ...oauth(call, at.web, { id: clientId, secret: clientSecret }, now),
    ...issues(call, at.api),
  };
}
