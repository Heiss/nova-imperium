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
  const gh = githubApi('cid', 'csecret', fetcher, () => 1_000, {
    web: 'https://web.test',
    api: 'https://api.test',
  });
  return { gh, seen };
}

describe('the OAuth of the App (#549)', () => {
  it('sends the admin to GitHub with the client ID and the state', () => {
    expect(fake([]).gh.authorizeUrl('st a/te')).toBe(
      'https://web.test/login/oauth/authorize?client_id=cid&state=st%20a%2Fte',
    );
  });

  it('exchanges the code for tokens that expire', async () => {
    const { gh, seen } = fake([
      [
        200,
        { access_token: 'ghu_a', expires_in: 28800, refresh_token: 'ghr_b' },
      ],
    ]);
    expect(await gh.exchange('code1')).toEqual({
      access: 'ghu_a',
      expires: 1_000 + 28_800_000,
      refresh: 'ghr_b',
    });
    expect(seen[0]).toMatchObject({
      url: 'https://web.test/login/oauth/access_token',
      method: 'POST',
      headers: { accept: 'application/json' },
      body: { client_id: 'cid', client_secret: 'csecret', code: 'code1' },
    });
  });

  it('takes a token that does not expire', async () => {
    const { gh } = fake([[200, { access_token: 'ghu_a' }]]);
    expect(await gh.exchange('c')).toEqual({
      access: 'ghu_a',
      expires: null,
      refresh: null,
    });
  });

  it('renews with the refresh token', async () => {
    const { gh, seen } = fake([
      [200, { access_token: 'ghu_c', expires_in: 10 }],
    ]);
    expect((await gh.refresh('ghr_b')).access).toBe('ghu_c');
    expect(seen[0]!.body).toEqual({
      client_id: 'cid',
      client_secret: 'csecret',
      grant_type: 'refresh_token',
      refresh_token: 'ghr_b',
    });
  });

  it('refuses an answer without a token, and an error status, without the token in the error', async () => {
    const { gh } = fake([
      [200, { error: 'bad_verification_code' }],
      [401, { message: 'nope' }],
    ]);
    await expect(gh.exchange('c')).rejects.toThrow(
      new GithubError(400, 'the connection'),
    );
    const err = await gh.refresh('ghr_secret').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GithubError);
    expect((err as GithubError).status).toBe(401);
    expect((err as Error).message).toBe(
      'GitHub: the renewal failed with status 401',
    );
    expect(String(err)).not.toContain('ghr_secret');
  });
});

describe('the issues of the reports (#549)', () => {
  const auth = {
    accept: 'application/vnd.github+json',
    authorization: 'Bearer ghu_t',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'nova-imperium',
  };

  it('finds the issue of a fingerprint in the repository by its label', async () => {
    const { gh, seen } = fake([
      [200, { items: [{ title: 'x' }, { number: 42 }] }],
      [200, { items: [] }],
      [200, {}],
    ]);
    expect(await gh.find('ghu_t', 'abc')).toBe(42);
    expect(seen[0]!.method).toBe('GET');
    expect(seen[0]!.headers).toEqual(auth);
    expect(decodeURIComponent(seen[0]!.url)).toBe(
      'https://api.test/search/issues?q=repo:Heiss/nova-imperium is:issue label:fehlerbericht "abc" in:body',
    );
    expect(await gh.find('ghu_t', 'abc')).toBeNull();
    expect(await gh.find('ghu_t', 'abc')).toBeNull();
  });

  it('creates an issue with the label and comments on one', async () => {
    const { gh, seen } = fake([
      [201, { number: 7 }],
      [201, {}],
    ]);
    expect(await gh.create('ghu_t', 'T', 'B')).toBe(7);
    expect(seen[0]).toEqual({
      url: 'https://api.test/repos/Heiss/nova-imperium/issues',
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: { title: 'T', body: 'B', labels: ['fehlerbericht'] },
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

  it('talks to github.com without endpoints of its own', () => {
    const gh = githubApi(
      'cid',
      's',
      async () => new Response('{}'),
      () => 0,
    );
    expect(gh.authorizeUrl('s')).toBe(
      'https://github.com/login/oauth/authorize?client_id=cid&state=s',
    );
  });
});
