// Fixtures of the loop queue tests (#697): issues, pull requests and snapshots
// with the fields the core reads, so a test names only what it is about.
import type { Issue, Pull, Snapshot } from '../../scripts/loop-model.ts';

export const MOMENT = '2026-12-03T12:00:00Z';

export function issue(
  number: number,
  labels: string[],
  extra: Partial<Issue> = {},
): Issue {
  return {
    number,
    title: `Issue ${number}`,
    labels,
    createdAt: '2026-11-01T00:00:00Z',
    geklaert: null,
    blockedBy: [],
    question: null,
    parent: null,
    children: [],
    body: '',
    decisions: [],
    progressSince: null,
    ...extra,
  };
}

/** A `ready` issue clarified on a day of November 2026. */
export const ready = (
  number: number,
  date: string,
  labels: string[] = [],
  extra: Partial<Issue> = {},
): Issue =>
  issue(number, ['ready', ...labels], {
    geklaert: `2026-11-${date}T10:00:00Z`,
    ...extra,
  });

export function pull(number: number, extra: Partial<Pull> = {}): Pull {
  return {
    number,
    title: `Pull ${number}`,
    branch: `claude/pull-${number}`,
    author: 'Heiss',
    draft: false,
    createdAt: '2026-12-01T00:00:00Z',
    ciGate: 'success',
    state: 'clean',
    closes: [],
    update: null,
    security: false,
    files: [],
    reviews: [],
    failure: null,
    ...extra,
  };
}

export function snapshot(extra: Partial<Snapshot> = {}): Snapshot {
  return {
    moment: MOMENT,
    issues: [],
    pulls: [],
    closed: [],
    nightly: [],
    releasePull: false,
    release: { version: null, tags: [], retroFiles: [] },
    branches: [],
    gates: [],
    ...extra,
  };
}
