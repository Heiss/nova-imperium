// The pure part of the DORA and loop metrics (#612): every number of the
// report is computed here from plain data, so that the same data gives the
// same report. `metrics.ts` reads the data from git and GitHub.
//
// The merge conflicts (owner, 2026-12-04): how many of the last pull requests
// had to resolve a conflict with `main`, which files the conflicts were in,
// and whether the share is falling toward its minimum. It helps to decide
// whether a file needs a new design pattern (a registry, a generated list, a
// file per entry) instead of one hand-kept list that every change touches.

const HOUR = 3_600_000;
const DAY_MS = 24 * HOUR;
const WEEK = 7 * DAY_MS;

/** One merged pull request, with what its branch went through before the merge. */
export interface MergedPull {
  number: number;
  title: string;
  author: string;
  /** The base branch of the pull request. */
  base: string;
  createdAt: string;
  mergedAt: string;
  /** The squash commit on the base branch. */
  mergeSha: string;
  /** The author date of the oldest own commit of the branch, else the creation of the pull request. */
  firstCommitAt: string;
  /** How often the base branch was merged into the branch. */
  syncs: number;
  /** The files of each of those merges that had a conflict, one list per conflicting merge. */
  conflicts: string[][];
  /** How often the head of the branch was force-pushed (a rebase hides its conflicts). */
  forcePushes: number;
}

/** A commit of a pull request, as GitHub lists it. */
export interface PullCommit {
  hash: string;
  authoredAt: string;
  parents: string[];
}

/**
 * The commits that belong to each pull request alone: a commit already
 * listed by a pull request merged earlier (a stacked branch, or a branch used
 * again after its squash merge) counts for that one only.
 */
export function ownCommits(
  pulls: readonly {
    number: number;
    mergedAt: string;
    commits: readonly PullCommit[];
  }[],
): Map<number, PullCommit[]> {
  const seen = new Set<string>();
  const mine = new Map<number, PullCommit[]>();
  for (const pull of [...pulls].sort(
    (first, second) =>
      time(first.mergedAt) - time(second.mergedAt) ||
      first.number - second.number,
  )) {
    mine.set(
      pull.number,
      pull.commits.filter((commit) => !seen.has(commit.hash)),
    );
    for (const commit of pull.commits) seen.add(commit.hash);
  }
  return mine;
}

/** A release tag. */
export interface Release {
  version: string;
  /** When the tag was created. */
  when: string;
}

/** A completed push run of the CI on `main`. */
export interface CiRun {
  runId: number;
  createdAt: string;
  updatedAt: string;
  /** `success`, `failure`, `cancelled`, … */
  conclusion: string;
}

/** A sign that a release failed: a revert on `main` or a `bug` issue that names a release. */
export interface FailureSign {
  kind: 'revert' | 'bug';
  /** The commit subject or the issue title and body. */
  text: string;
  when: string;
  /** The issue number or the short commit hash. */
  label: string;
}

export const hasConflict = (pull: MergedPull): boolean =>
  pull.conflicts.length > 0;

export const isRenovatePull = (pull: MergedPull): boolean =>
  pull.author === 'renovate[bot]';

const time = (text: string): number => Date.parse(text);

export function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The value below which `share` of the values lie (nearest rank). */
export function percentile(
  values: readonly number[],
  share: number,
): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((first, second) => first - second);
  const rank = Math.max(1, Math.ceil(share * sorted.length));
  return sorted[rank - 1];
}

/** The slope of the least-squares line through the points (x = 0, 1, 2, …). */
export function slope(values: readonly number[]): number {
  const count = values.length;
  if (count < 2) return 0;
  const meanX = (count - 1) / 2;
  const meanY = values.reduce((total, value) => total + value, 0) / count;
  let above = 0;
  let below = 0;
  values.forEach((value, index) => {
    above += (index - meanX) * (value - meanY);
    below += (index - meanX) ** 2;
  });
  return above / below;
}

export type Trend = 'falling' | 'steady' | 'rising' | 'too few data';

export interface ConflictWindow {
  /** The first and the last pull request of the window. */
  from: number;
  last: number;
  pulls: number;
  withConflict: number;
  share: number;
}

export interface ConflictReport {
  pulls: number;
  withConflict: number;
  share: number;
  /** Pull requests whose branch was rebased: conflicts there are not visible. */
  rebased: number;
  /** The merges of `main` into a branch, per pull request. */
  syncsPerPull: number;
  /** Oldest window first. */
  windows: ConflictWindow[];
  /** The change of the share per window (−0.05: five points less per window). */
  slope: number;
  trend: Trend;
  /** The share of the newest two windows is at most `MINIMUM_SHARE`. */
  atMinimum: boolean;
  /** The files with the most conflicts, the most first. */
  hotspots: { file: string; conflicts: number; pulls: number[] }[];
  /** The pull requests with a conflict, newest first. */
  conflicted: { number: number; title: string; files: string[] }[];
}

/** A share of conflicts this low counts as the minimum: one pull request in ten. */
export const MINIMUM_SHARE = 0.1;

/** A change of the share by less than this per window counts as steady. */
const STEADY_SLOPE = 0.02;

/** The newest two windows together stay at or under the minimum: one good window can be luck. */
function atMinimum(windows: readonly ConflictWindow[]): boolean {
  const newest = windows.slice(-2);
  const pulls = newest.reduce((total, window) => total + window.pulls, 0);
  const withConflict = newest.reduce(
    (total, window) => total + window.withConflict,
    0,
  );
  return pulls > 0 && withConflict / pulls <= MINIMUM_SHARE;
}

function windowsOf(
  ordered: readonly MergedPull[],
  size: number,
): ConflictWindow[] {
  const windows: ConflictWindow[] = [];
  for (let start = 0; start < ordered.length; start += size) {
    const part = ordered.slice(start, start + size);
    const withConflict = part.filter(hasConflict).length;
    windows.push({
      from: part[0]!.number,
      last: part.at(-1)!.number,
      pulls: part.length,
      withConflict,
      share: withConflict / part.length,
    });
  }
  return windows;
}

function trendOf(windows: readonly ConflictWindow[], rate: number): Trend {
  if (windows.length < 3) return 'too few data';
  if (rate <= -STEADY_SLOPE) return 'falling';
  return rate >= STEADY_SLOPE ? 'rising' : 'steady';
}

function hotspotsOf(
  ordered: readonly MergedPull[],
): ConflictReport['hotspots'] {
  const byFile = new Map<string, { conflicts: number; pulls: Set<number> }>();
  for (const pull of ordered)
    for (const file of pull.conflicts.flat()) {
      const entry = byFile.get(file) ?? { conflicts: 0, pulls: new Set() };
      entry.conflicts++;
      entry.pulls.add(pull.number);
      byFile.set(file, entry);
    }
  return [...byFile]
    .map(([file, entry]) => ({
      file,
      conflicts: entry.conflicts,
      pulls: [...entry.pulls].sort((first, second) => first - second),
    }))
    .sort(
      (first, second) =>
        second.pulls.length - first.pulls.length ||
        second.conflicts - first.conflicts ||
        first.file.localeCompare(second.file),
    );
}

const average = (values: readonly number[]): number =>
  values.length === 0
    ? 0
    : values.reduce((total, value) => total + value, 0) / values.length;

/** The conflicts of the pull requests, cut into windows of `size` in the order of their merge. */
export function conflictReport(
  pulls: readonly MergedPull[],
  size = 10,
): ConflictReport {
  const ordered = [...pulls].sort(
    (first, second) => time(first.mergedAt) - time(second.mergedAt),
  );
  const windows = windowsOf(ordered, size);
  const rate = slope(windows.map((window) => window.share));
  const withConflict = ordered.filter(hasConflict);
  return {
    pulls: ordered.length,
    withConflict: withConflict.length,
    share: ordered.length === 0 ? 0 : withConflict.length / ordered.length,
    rebased: ordered.filter((pull) => pull.forcePushes > 0).length,
    syncsPerPull: average(ordered.map((pull) => pull.syncs)),
    windows,
    slope: rate,
    trend: trendOf(windows, rate),
    atMinimum: atMinimum(windows),
    hotspots: hotspotsOf(ordered),
    conflicted: withConflict.reverse().map((pull) => ({
      number: pull.number,
      title: pull.title,
      files: [...new Set(pull.conflicts.flat())].sort(),
    })),
  };
}

/** The first release tag created at or after the merge whose commit contains it, if any. */
export type ReleaseOf = (pull: MergedPull) => Release | undefined;

export interface DoraReport {
  /** The window of the report. */
  since: string;
  until: string;
  weeks: number;
  /** Deployment frequency. */
  releases: Release[];
  releasesPerWeek: number;
  daysSinceLastRelease: number | undefined;
  /** Lead time for changes, in hours: from the first commit to the release that contains it. */
  leadTime: {
    released: number;
    unreleased: number;
    medianHours: number | undefined;
    p90Hours: number | undefined;
    /** From the first commit to the merge, for every pull request. */
    medianToMergeHours: number | undefined;
  };
  /** Change failure rate. */
  changeFailure: {
    releases: number;
    failed: { version: string; signs: string[] }[];
    rate: number | undefined;
  };
  /** Time to restore, in hours: a red push run of `main` until the next green one. */
  restore: {
    incidents: number;
    medianHours: number | undefined;
    longestHours: number | undefined;
    /** `main` is red right today. */
    redNow: boolean;
  };
  /** The loop's own numbers. */
  loop: {
    mergesPerDay: number;
    redRunShare: number | undefined;
  };
}

/** The tag of a hotfix base branch, a revert or a bug issue that names the release (the first one it names), between it and the next release. */
export function failedReleases(
  releases: readonly Release[],
  signs: readonly FailureSign[],
  hotfixPulls: readonly MergedPull[],
): { version: string; signs: string[] }[] {
  const ordered = [...releases].sort(
    (first, second) => time(first.when) - time(second.when),
  );
  const failed: { version: string; signs: string[] }[] = [];
  // A bug issue that names several releases counts for the first of them only.
  const claimed = new Set<string>();
  ordered.forEach((release, index) => {
    const start = time(release.when);
    const stop =
      index + 1 < ordered.length ? time(ordered[index + 1]!.when) : Infinity;
    const inside = (when: string): boolean =>
      time(when) > start && time(when) <= stop;
    const found = [
      ...hotfixPulls
        .filter((pull) => inside(pull.mergedAt))
        .map((pull) => `hotfix #${pull.number}`),
      ...signs
        .filter((sign) => sign.kind === 'revert' && inside(sign.when))
        .map((sign) => `revert ${sign.label}`),
      ...signs
        .filter(
          (sign) =>
            sign.kind === 'bug' &&
            !claimed.has(sign.label) &&
            time(sign.when) > start &&
            namesTag(sign.text, release.version),
        )
        .map((sign) => {
          claimed.add(sign.label);
          return `bug #${sign.label}`;
        }),
    ];
    if (found.length > 0)
      failed.push({ version: release.version, signs: found });
  });
  return failed;
}

/** The text names the tag as a whole word (26.11.3 is not 26.11.30). */
export function namesTag(text: string, version: string): boolean {
  let from = 0;
  for (;;) {
    const index = text.indexOf(version, from);
    if (index < 0) return false;
    const before = text[index - 1] ?? ' ';
    const after = text[index + version.length] ?? ' ';
    if (!/[\d.]/.test(before) && !/\d/.test(after)) return true;
    // A trailing dot ends a sentence; a dot and a digit continue the tag.
    from = index + 1;
  }
}

/** The red phases of `main`: from the first red run to the next green one, in hours. */
export function restoreTimes(runs: readonly CiRun[]): {
  hours: number[];
  redNow: boolean;
} {
  const ordered = [...runs]
    .filter(
      (ciRun) =>
        ciRun.conclusion === 'success' || ciRun.conclusion === 'failure',
    )
    .sort((first, second) => time(first.createdAt) - time(second.createdAt));
  const hours: number[] = [];
  let redSince: number | undefined;
  for (const ciRun of ordered) {
    if (ciRun.conclusion === 'failure') redSince ??= time(ciRun.updatedAt);
    else if (redSince !== undefined) {
      hours.push((time(ciRun.updatedAt) - redSince) / HOUR);
      redSince = undefined;
    }
  }
  return { hours, redNow: redSince !== undefined };
}

export interface DoraInput {
  today: string;
  weeks: number;
  pulls: readonly MergedPull[];
  /** Pull requests into a hotfix branch, merged in the window. */
  hotfixPulls: readonly MergedPull[];
  releases: readonly Release[];
  releaseOf: ReleaseOf;
  signs: readonly FailureSign[];
  runs: readonly CiRun[];
}

function leadTimeOf(
  input: DoraInput,
  pulls: readonly MergedPull[],
): DoraReport['leadTime'] {
  const lead: number[] = [];
  for (const pull of pulls) {
    const release = input.releaseOf(pull);
    if (release)
      lead.push((time(release.when) - time(pull.firstCommitAt)) / HOUR);
  }
  return {
    released: lead.length,
    unreleased: pulls.length - lead.length,
    medianHours: median(lead),
    p90Hours: percentile(lead, 0.9),
    medianToMergeHours: median(
      pulls.map(
        (pull) => (time(pull.mergedAt) - time(pull.firstCommitAt)) / HOUR,
      ),
    ),
  };
}

function restoreOf(runs: readonly CiRun[]): DoraReport['restore'] {
  const restore = restoreTimes(runs);
  return {
    incidents: restore.hours.length,
    medianHours: median(restore.hours),
    longestHours: restore.hours.length ? Math.max(...restore.hours) : undefined,
    redNow: restore.redNow,
  };
}

export function doraReport(input: DoraInput): DoraReport {
  const until = time(input.today);
  const since = until - input.weeks * WEEK;
  const inWindow = (when: string): boolean =>
    time(when) > since && time(when) <= until;
  const releases = input.releases
    .filter((release) => inWindow(release.when))
    .sort((first, second) => time(first.when) - time(second.when));
  const latest = [...input.releases].sort(
    (first, second) => time(second.when) - time(first.when),
  )[0];
  const pulls = input.pulls.filter((pull) => inWindow(pull.mergedAt));
  const failed = failedReleases(releases, input.signs, input.hotfixPulls);
  const runs = input.runs.filter((ciRun) => inWindow(ciRun.createdAt));
  const decided = runs.filter(
    (ciRun) => ciRun.conclusion === 'success' || ciRun.conclusion === 'failure',
  );
  return {
    since: new Date(since).toISOString(),
    until: input.today,
    weeks: input.weeks,
    releases,
    releasesPerWeek: releases.length / input.weeks,
    daysSinceLastRelease: latest
      ? (until - time(latest.when)) / DAY_MS
      : undefined,
    leadTime: leadTimeOf(input, pulls),
    changeFailure: {
      releases: releases.length,
      failed,
      rate: releases.length === 0 ? undefined : failed.length / releases.length,
    },
    restore: restoreOf(runs),
    loop: {
      mergesPerDay: pulls.length / (input.weeks * 7),
      redRunShare:
        decided.length === 0
          ? undefined
          : decided.filter((ciRun) => ciRun.conclusion === 'failure').length /
            decided.length,
    },
  };
}

/** The upper bounds (elite, high, medium) of a metric where less is better; a value above the last is low. */
const LEVELS = {
  lead: [24, 7 * 24, 30 * 24], // hours
  failure: [0.05, 0.1, 0.15], // share
  restore: [1, 24, 7 * 24], // hours
} as const;
const NAMES = ['elite', 'high', 'medium', 'low'] as const;

/**
 * The DORA performance level of a value, after the bands of the DORA report
 * (elite, high, medium, low); a guide, not a target (the owner sets the
 * targets after four weeks of data, #612).
 */
export function levelOf(
  metric: 'frequency' | 'lead' | 'failure' | 'restore',
  value: number | undefined,
): string {
  if (value === undefined) return '–';
  const index =
    metric === 'frequency'
      ? [7, 1, 0.25].findIndex((least) => value >= least) // releases per week: more is better
      : LEVELS[metric].findIndex((most) => value <= most);
  return NAMES[index < 0 ? 3 : index]!;
}

const percent = (share: number | undefined): string =>
  share === undefined ? '–' : `${Math.round(share * 100)} %`;

/** Hours as „5.2 h“ or, from two days on, „3.1 d“. */
export function duration(hours: number | undefined): string {
  if (hours === undefined) return '–';
  return hours >= 48 ? `${(hours / 24).toFixed(1)} d` : `${hours.toFixed(1)} h`;
}

const TREND_TEXT: Record<Trend, string> = {
  falling: 'falling',
  steady: 'steady',
  rising: 'rising',
  'too few data': 'too few data for a trend',
};

/** The verdict on the conflicts in one sentence. */
export function conflictVerdict(report: ConflictReport): string {
  if (report.pulls === 0) return 'No merged pull request found.';
  if (report.atMinimum && report.trend !== 'rising')
    return 'At the minimum: the newest pull requests merge without conflicts; no new design pattern is needed for conflicts.';
  const best = report.hotspots
    .filter((spot) => spot.pulls.length >= 2)
    .slice(0, 3)
    .map((spot) => `\`${spot.file}\``);
  const where = best.length
    ? ` The files that conflict again and again (${best.join(', ')}) are the candidates for a new pattern (a registry, a generated list, one file per entry).`
    : ' No file conflicts more than once: the conflicts are spread, a pattern for one file would not help.';
  if (report.trend === 'falling')
    return `On a good way: the share of conflicts is falling, but not yet at the minimum of ${percent(MINIMUM_SHARE)}.${where}`;
  if (report.trend === 'rising')
    return `Not on a good way: the share of conflicts is rising.${where}`;
  return `Not falling: the share of conflicts stays at about ${percent(report.windows.at(-1)?.share)}.${where}`;
}

const linkOf =
  (repo: string) =>
  (number: number): string =>
    `[#${number}](https://github.com/${repo}/pull/${number})`;

function doraLines(dora: DoraReport): string[] {
  const last =
    dora.daysSinceLastRelease === undefined
      ? '–'
      : `${dora.daysSinceLastRelease.toFixed(1)} d ago`;
  const lead = dora.leadTime;
  const failure = dora.changeFailure;
  const restore = dora.restore;
  const lines = [
    '## DORA',
    '',
    '| Metric | Value | Level |',
    '| --- | --- | --- |',
    `| Deployment frequency | ${dora.releasesPerWeek.toFixed(1)} releases per week (${dora.releases.length}; last one ${last}) | ${levelOf('frequency', dora.releasesPerWeek)} |`,
    `| Lead time for changes | median ${duration(lead.medianHours)}, p90 ${duration(lead.p90Hours)} (${lead.released} released, ${lead.unreleased} waiting) | ${levelOf('lead', lead.medianHours)} |`,
    `| Change failure rate | ${percent(failure.rate)} (${failure.failed.length} of ${failure.releases} releases) | ${levelOf('failure', failure.rate)} |`,
    `| Time to restore | median ${duration(restore.medianHours)}, longest ${duration(restore.longestHours)} (${restore.incidents} red phases of \`main\`${restore.redNow ? ', red now' : ''}) | ${levelOf('restore', restore.medianHours)} |`,
    '',
    `Loop: ${dora.loop.mergesPerDay.toFixed(1)} merges per day, ${percent(dora.loop.redRunShare)} of the push runs of \`main\` red, first commit to merge in a median of ${duration(lead.medianToMergeHours)}.`,
  ];
  if (failure.failed.length > 0)
    lines.push(
      '',
      'Failed releases (a hotfix, a revert or a `bug` issue that names the release):',
      '',
      ...failure.failed.map(
        (entry) => `- ${entry.version}: ${entry.signs.join(', ')}`,
      ),
    );
  return lines;
}

function conflictLines(conflicts: ConflictReport, repo: string): string[] {
  const link = linkOf(repo);
  const lines = [
    '## Merge conflicts',
    '',
    `${conflicts.withConflict} of ${conflicts.pulls} pull requests (${percent(conflicts.share)}) resolved a conflict with \`main\`; \`main\` was merged into a branch ${conflicts.syncsPerPull.toFixed(1)} times per pull request; ${conflicts.rebased} branches were force-pushed (their conflicts are not visible). Trend: ${TREND_TEXT[conflicts.trend]} (${(conflicts.slope * 100).toFixed(1)} points per window).`,
    '',
    `**${conflictVerdict(conflicts)}**`,
    '',
    '| Pull requests | With conflict | Share |',
    '| --- | --- | --- |',
    ...conflicts.windows.map(
      (window) =>
        `| #${window.from} to #${window.last} | ${window.withConflict} of ${window.pulls} | ${percent(window.share)} |`,
    ),
  ];
  if (conflicts.hotspots.length > 0)
    lines.push(
      '',
      '| File | Conflicts | Pull requests |',
      '| --- | --- | --- |',
      ...conflicts.hotspots
        .slice(0, 15)
        .map(
          (spot) =>
            `| \`${spot.file}\` | ${spot.conflicts} | ${spot.pulls.map(link).join(', ')} |`,
        ),
    );
  return lines;
}

/** The report as Markdown. */
export function renderReport(
  conflicts: ConflictReport,
  dora: DoraReport,
  repo: string,
): string {
  const lines = [
    `# Delivery metrics of ${repo}`,
    '',
    `${dora.since.slice(0, 10)} to ${dora.until.slice(0, 10)} (${dora.weeks} weeks); the merge conflicts of the last ${conflicts.pulls} merged pull requests.`,
    '',
    ...doraLines(dora),
    '',
    ...conflictLines(conflicts, repo),
  ];
  return `${lines.join('\n')}\n`;
}
