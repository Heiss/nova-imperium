// The error reports to GitHub in the tab „Fehler“ (#549): the calls of the
// buttons, the code of the device flow and the polls at the pace of the
// server, and a refusal in the block.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  autoGithubReport,
  bindGithubReport,
  disconnectGithubReport,
  githubReport,
  loadGithubReport,
  reportToGithub,
  startGithubReport,
} from './github-report.svelte.ts';

const STATUS = {
  configured: true,
  connected: { since: 5, by: 'Boss' },
  auto: false,
};

let calls: [string, unknown][];
let answers: Record<string, () => Record<string, unknown> | Error>;
let toasts: string[];
let waited: number[];

beforeEach(() => {
  calls = [];
  toasts = [];
  waited = [];
  answers = {};
  bindGithubReport({
    api: async (url, body) => {
      calls.push([url, body]);
      const answer = answers[url]?.() ?? { github: STATUS };
      if (answer instanceof Error) throw answer;
      return answer;
    },
    toast: (msg) => toasts.push(msg),
    wait: async (ms) => {
      waited.push(ms);
    },
  });
});
afterEach(() => {
  githubReport.status = null;
  githubReport.notice = null;
  githubReport.connecting = null;
});

describe('the block of the error reports (#549)', () => {
  it('reads the state of the connection', async () => {
    await loadGithubReport();
    expect(calls).toEqual([['/api/admin/github', {}]]);
    expect(githubReport.status).toEqual(STATUS);
  });

  it('shows the code, polls at the pace of the server until connected, then hides it', async () => {
    const CODE = { code: 'WDJB-MJHT', url: 'https://gh.test/d', until: 9 };
    answers['/api/admin/github/start'] = () => CODE;
    const polls: Record<string, unknown>[] = [
      { wait: 5000 },
      { wait: 10000 },
      { github: STATUS },
    ];
    const seen: (typeof githubReport.connecting)[] = [];
    answers['/api/admin/github/connect'] = () => {
      seen.push(githubReport.connecting);
      return polls.shift()!;
    };
    await startGithubReport();
    expect(seen).toEqual([CODE, CODE, CODE]);
    expect(waited).toEqual([5000, 10000]);
    expect(calls.map(([url]) => url)).toEqual([
      '/api/admin/github/start',
      '/api/admin/github/connect',
      '/api/admin/github/connect',
      '/api/admin/github/connect',
    ]);
    expect(githubReport.status).toEqual(STATUS);
    expect(githubReport.connecting).toBeNull();
    expect(toasts).toEqual(['Mit GitHub verbunden.']);
  });

  it('shows a refusal or an expired code and hides the code', async () => {
    answers['/api/admin/github/start'] = () => ({
      code: 'X',
      url: 'u',
      until: 1,
    });
    answers['/api/admin/github/connect'] = () =>
      new Error('Der Code ist abgelaufen. Bitte noch einmal verbinden.');
    await startGithubReport();
    expect(githubReport.notice).toBe(
      'Der Code ist abgelaufen. Bitte noch einmal verbinden.',
    );
    expect(githubReport.connecting).toBeNull();
    expect(toasts).toEqual([]);
    answers['/api/admin/github/start'] = () =>
      new Error('Die GitHub-App ist nicht eingerichtet.');
    await startGithubReport();
    expect(githubReport.notice).toBe('Die GitHub-App ist nicht eingerichtet.');
  });

  it('disconnects, switches and reports, and clears an old refusal', async () => {
    githubReport.notice = 'old';
    await disconnectGithubReport();
    expect(githubReport.notice).toBeNull();
    await autoGithubReport(true);
    answers['/api/admin/github/report'] = () => ({
      msg: 'An GitHub gemeldet.',
    });
    await reportToGithub();
    expect(calls).toEqual([
      ['/api/admin/github/disconnect', {}],
      ['/api/admin/github/auto', { on: true }],
      ['/api/admin/github/report', {}],
    ]);
    expect(toasts).toEqual(['An GitHub gemeldet.']);
  });

  it('reads the state again after a refused report: the connection may be gone (#561)', async () => {
    githubReport.status = STATUS;
    const gone = 'GitHub ist nicht verbunden. Bitte noch einmal verbinden.';
    answers['/api/admin/github/report'] = () => new Error(gone);
    answers['/api/admin/github'] = () => ({
      github: { ...STATUS, connected: null },
    });
    await reportToGithub();
    expect(githubReport.notice).toBe(gone);
    expect(githubReport.status).toEqual({ ...STATUS, connected: null });
    expect(calls.map(([url]) => url)).toEqual([
      '/api/admin/github/report',
      '/api/admin/github',
    ]);
    // Should that read fail too, the block keeps what it showed.
    answers['/api/admin/github'] = () => new Error('offline');
    githubReport.status = STATUS;
    await reportToGithub();
    expect(githubReport.notice).toBe(gone);
    expect(githubReport.status).toEqual(STATUS);
  });
});
