// The release pull request that the merge queue missed (#787): when it is
// stuck, and the calls that switch auto-merge off and on.
import { describe, expect, it } from 'vitest';
import {
  DISABLE,
  ENABLE,
  type Fetch,
  inQueue,
  RELEASE_BRANCH,
  stuck,
  WAIT_MINUTES,
  type Watched,
  watch,
} from '../../scripts/queue-watch.ts';

const MOMENT = Date.parse('2026-12-05T15:00:00Z');
const minutesAgo = (count: number): string =>
  new Date(MOMENT - count * 60_000).toISOString();

const waiting = (over: Partial<Watched> = {}): Watched => ({
  number: 767,
  autoMerge: true,
  state: 'clean',
  gateDoneAt: minutesAgo(WAIT_MINUTES + 1),
  queueBranches: [],
  ...over,
});

const HEAD = Object.fromEntries([['sha', 'abc']]);

describe('a release pull request the queue missed (#787)', () => {
  it('is stuck when auto-merge is on, nothing blocks it, its gate is old and no queue run names it', () => {
    expect(stuck(waiting(), MOMENT)).toBe(true);
  });

  it('is not stuck in any other case', () => {
    expect(stuck(waiting({ autoMerge: false }), MOMENT)).toBe(false);
    expect(stuck(waiting({ state: 'blocked' }), MOMENT)).toBe(false);
    expect(stuck(waiting({ gateDoneAt: null }), MOMENT)).toBe(false);
    expect(
      stuck(waiting({ gateDoneAt: minutesAgo(WAIT_MINUTES) }), MOMENT),
    ).toBe(false);
    expect(
      stuck(
        waiting({ queueBranches: ['gh-readonly-queue/main/pr-767-abc'] }),
        MOMENT,
      ),
    ).toBe(false);
  });

  it('finds a pull request in the names of the merge group runs by its whole number', () => {
    expect(inQueue(['gh-readonly-queue/main/pr-767-abc'], 767)).toBe(true);
    expect(inQueue(['gh-readonly-queue/main/pr-7670-abc'], 767)).toBe(false);
    expect(inQueue(['gh-readonly-queue/main/pr-1767-abc'], 767)).toBe(false);
    expect(inQueue([], 767)).toBe(false);
  });
});

/** A fake GitHub: the answers by the end of the URL, and the GraphQL calls recorded. */
function github(
  over: { open?: unknown[]; autoMerge?: boolean; queue?: string[] } = {},
): { fetcher: Fetch; mutations: string[]; urls: string[] } {
  const mutations: string[] = [];
  const urls: string[] = [];
  const fetcher: Fetch = (address, init) => {
    urls.push(address);
    if (address.endsWith('/graphql')) {
      mutations.push(String(JSON.parse(String(init.body)).query));
      return Promise.resolve(Response.json({ data: {} }));
    }
    if (address.includes('/pulls?state=open'))
      return Promise.resolve(
        Response.json(
          over.open ?? [{ number: 767, node_id: 'PR_767', head: HEAD }],
        ),
      );
    if (address.includes('/pulls/767'))
      return Promise.resolve(
        Response.json({
          number: 767,
          node_id: 'PR_767',
          head: HEAD,
          auto_merge:
            over.autoMerge === false ? null : { merge_method: 'squash' },
          mergeable_state: 'clean',
        }),
      );
    if (address.includes('/check-runs'))
      return Promise.resolve(
        Response.json({
          check_runs: [
            {
              name: 'CI Gate',
              conclusion: 'failure',
              completed_at: minutesAgo(1),
            },
            {
              name: 'CI Gate',
              conclusion: 'success',
              completed_at: minutesAgo(30),
            },
            {
              name: 'Lint',
              conclusion: 'success',
              completed_at: minutesAgo(40),
            },
          ],
        }),
      );
    return Promise.resolve(
      Response.json({
        workflow_runs: (over.queue ?? []).map((name) => ({
          head_branch: name,
        })),
      }),
    );
  };
  return { fetcher, mutations, urls };
}

describe('the watch of the release pull request (#787)', () => {
  it('asks for the release branch of the owner', async () => {
    const fake = github({ open: [] });
    expect(await watch('o/r', 'read', 'write', fake.fetcher, MOMENT)).toBe(
      'No release pull request is open.',
    );
    expect(fake.urls[0]).toContain(
      `head=o:${encodeURIComponent(RELEASE_BRANCH)}`,
    );
  });

  it('switches auto-merge off and on, in that order, when the queue missed it', async () => {
    const fake = github();
    expect(await watch('o/r', 'read', 'write', fake.fetcher, MOMENT)).toMatch(
      /^#767: the queue had not taken it/,
    );
    expect(fake.mutations).toEqual([DISABLE, ENABLE]);
  });

  it('does nothing when a merge group run names the pull request or auto-merge is off', async () => {
    const queued = github({ queue: ['gh-readonly-queue/main/pr-767-abc'] });
    expect(await watch('o/r', 'read', 'write', queued.fetcher, MOMENT)).toBe(
      '#767: nothing to do (auto-merge on, clean).',
    );
    expect(queued.mutations).toEqual([]);
    const disabled = github({ autoMerge: false });
    expect(await watch('o/r', 'read', 'write', disabled.fetcher, MOMENT)).toBe(
      '#767: nothing to do (auto-merge off, clean).',
    );
  });

  it('fails when GitHub refuses a read or a mutation', async () => {
    await expect(
      watch(
        'o/r',
        'read',
        'write',
        () => Promise.resolve(new Response('no', { status: 500 })),
        MOMENT,
      ),
    ).rejects.toThrow('release pull request: 500');
    const refusing: Fetch = (address, init) =>
      address.endsWith('/graphql')
        ? Promise.resolve(Response.json({ errors: [{ message: 'denied' }] }))
        : github().fetcher(address, init);
    await expect(
      watch('o/r', 'read', 'write', refusing, MOMENT),
    ).rejects.toThrow('auto-merge: 200 denied');
  });
});
