// The calls of the GitHub App (#549), against a fake GitHub.
import { describe, expect, it } from 'vitest';
import { type Fetch, GithubError, githubApi } from './github.ts';

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fake(answers: [status: number, body: unknown][]) {
  const seen: Seen[] = [];
  const fetcher: Fetch = async (url, init) => {
    seen.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    const [status, body] = answers.shift() ?? [500, {}];
    return new Response(JSON.stringify(body), { status });
  };
  const gh = githubApi('cid', fetcher, () => 1_000, {
    web: 'https://web.test',
    api: 'https://api.test',
  });
  return { gh, seen };
}

const FORM = {
  accept: 'application/json',
  'content-type': 'application/json',
  'user-agent': 'nova-imperium',
};

describe('the device flow of the App (#549; owner, 2026-12-01)', () => {
  it('asks GitHub for the codes with the client ID only', async () => {
    const { gh, seen } = fake([
      [
        200,
        {
          device_code: 'dev1',
          user_code: 'WDJB-MJHT',
          verification_uri: 'https://web.test/login/device',
          expires_in: 899,
          interval: 7,
        },
      ],
      [200, { device_code: 'dev2', user_code: 'AAAA-BBBB' }],
      [200, { user_code: 'X' }],
      [200, { device_code: 'd' }],
    ]);
    expect(await gh.start()).toEqual({
      device: 'dev1',
      user: 'WDJB-MJHT',
      url: 'https://web.test/login/device',
      expiresIn: 899,
      interval: 7,
    });
    expect(seen[0]).toEqual({
      url: 'https://web.test/login/device/code',
      method: 'POST',
      headers: FORM,
      body: { client_id: 'cid' },
    });
    // Without the address, the times or with odd ones: GitHub's defaults.
    expect(await gh.start()).toEqual({
      device: 'dev2',
      user: 'AAAA-BBBB',
      url: 'https://web.test/login/device',
      expiresIn: 900,
      interval: 5,
    });
    for (let i = 0; i < 2; i++)
      await expect(gh.start()).rejects.toThrow(
        'GitHub: the connection failed with status 502',
      );
  });

  it('polls: waits, slows down, and takes tokens that expire or do not', async () => {
    const { gh, seen } = fake([
      [200, { error: 'authorization_pending' }],
      [200, { error: 'slow_down', interval: 10 }],
      [
        200,
        {
          access_token: 'ghu_a',
          expires_in: 28800,
          refresh_token: 'ghr_r',
        },
      ],
      [200, { access_token: 'ghu_b' }],
    ]);
    expect(await gh.poll('dev1')).toBe('pending');
    expect(seen[0]).toEqual({
      url: 'https://web.test/login/oauth/access_token',
      method: 'POST',
      headers: FORM,
      body: {
        client_id: 'cid',
        device_code: 'dev1',
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      },
    });
    expect(await gh.poll('dev1')).toBe('slower');
    expect(await gh.poll('dev1')).toEqual({
      access: 'ghu_a',
      expires: 1_000 + 28_800_000,
      refresh: 'ghr_r',
    });
    expect(await gh.poll('dev1')).toEqual({
      access: 'ghu_b',
      expires: null,
      refresh: null,
    });
  });

  it('renews with the refresh token and the client ID, no secret', async () => {
    const { gh, seen } = fake([
      [200, { access_token: 'ghu_n', expires_in: 1 }],
    ]);
    expect(await gh.refresh('ghr_r')).toEqual({
      access: 'ghu_n',
      expires: 2_000,
      refresh: null,
    });
    expect(seen[0]!.body).toEqual({
      client_id: 'cid',
      grant_type: 'refresh_token',
      refresh_token: 'ghr_r',
    });
  });

  it('refuses an expired or denied code and an error status, without a token in the error', async () => {
    const { gh } = fake([
      [200, { error: 'expired_token' }],
      [200, { error: 'access_denied' }],
      [401, {}],
      [200, { error: 'bad_refresh_token' }],
    ]);
    await expect(gh.poll('d')).rejects.toThrow(
      'GitHub: the connection failed with status 400',
    );
    await expect(gh.poll('d')).rejects.toThrow(GithubError);
    await expect(gh.start()).rejects.toThrow(
      'GitHub: the connection failed with status 401',
    );
    const err = await gh.refresh('ghr_secret').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GithubError);
    expect((err as GithubError).status).toBe(400);
    expect(String(err)).toBe(
      'GithubError: GitHub: the renewal failed with status 400',
    );
  });
});

describe('the issues of the reports (#549)', () => {
  const auth = {
    accept: 'application/vnd.github+json',
    authorization: 'Bearer ghu_t',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'nova-imperium',
  };

  it('finds the issue of a fingerprint in the repository, without a label (owner, 2026-12-01)', async () => {
    const { gh, seen } = fake([
      [200, { items: [{ title: 'x' }, { number: 42 }] }],
      [200, { items: [] }],
      [200, {}],
    ]);
    expect(await gh.find('ghu_t', 'abc')).toBe(42);
    expect(seen[0]!.method).toBe('GET');
    expect(seen[0]!.headers).toEqual(auth);
    expect(decodeURIComponent(seen[0]!.url)).toBe(
      'https://api.test/search/issues?q=repo:Heiss/nova-imperium is:issue "abc" in:body',
    );
    expect(await gh.find('ghu_t', 'abc')).toBeNull();
    expect(await gh.find('ghu_t', 'abc')).toBeNull();
  });

  it('creates an issue without a label (a workflow sets it) and comments on one', async () => {
    const { gh, seen } = fake([
      [201, { number: 7 }],
      [201, {}],
    ]);
    expect(await gh.create('ghu_t', 'T', 'B')).toBe(7);
    expect(seen[0]).toEqual({
      url: 'https://api.test/repos/Heiss/nova-imperium/issues',
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: { title: 'T', body: 'B' },
    });
    await gh.comment('ghu_t', 7, 'C');
    expect(seen[1]).toMatchObject({
      url: 'https://api.test/repos/Heiss/nova-imperium/issues/7/comments',
      method: 'POST',
      body: { body: 'C' },
    });
  });

  it('refuses a refusal of GitHub and an issue without a number', async () => {
    const { gh } = fake([
      [403, {}],
      [201, {}],
      [404, {}],
    ]);
    await expect(gh.create('ghu_t', 'T', 'B')).rejects.toThrow(
      'GitHub: the new issue failed with status 403',
    );
    await expect(gh.create('ghu_t', 'T', 'B')).rejects.toThrow(
      'GitHub: the new issue failed with status 502',
    );
    await expect(gh.comment('ghu_t', 1, 'C')).rejects.toThrow(
      'GitHub: the comment failed with status 404',
    );
  });

  it('talks to github.com without endpoints of its own', async () => {
    const urls: string[] = [];
    const gh = githubApi(
      'cid',
      async (url) => {
        urls.push(url);
        return new Response(JSON.stringify({ items: [] }));
      },
      () => 0,
    );
    await gh.find('t', 'f');
    await gh.poll('d').catch(() => undefined);
    expect(urls.map((u) => new URL(u).origin)).toEqual([
      'https://api.github.com',
      'https://github.com',
    ]);
  });
});
