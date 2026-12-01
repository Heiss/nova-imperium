// The error reports to GitHub in the tab „Fehler“ (#549): the calls of the
// buttons, the return from GitHub with the code cleaned from the address at
// once, and a refusal in the block.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  autoGithubReport,
  bindGithubReport,
  disconnectGithubReport,
  finishGithubReport,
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
let gone: string[];

beforeEach(() => {
  calls = [];
  toasts = [];
  gone = [];
  answers = {};
  bindGithubReport({
    api: async (url, body) => {
      calls.push([url, body]);
      const answer = answers[url]?.() ?? { github: STATUS };
      if (answer instanceof Error) throw answer;
      return answer;
    },
    toast: (msg) => toasts.push(msg),
    go: (url) => gone.push(url),
  });
});
afterEach(() => {
  githubReport.status = null;
  githubReport.notice = null;
});

describe('the block of the error reports (#549)', () => {
  it('reads the state of the connection', async () => {
    await loadGithubReport();
    expect(calls).toEqual([['/api/admin/github', {}]]);
    expect(githubReport.status).toEqual(STATUS);
  });

  it('goes to GitHub to connect', async () => {
    answers['/api/admin/github/start'] = () => ({ url: 'https://gh.test/a' });
    await startGithubReport();
    expect(gone).toEqual(['https://gh.test/a']);
  });

  it('finishes the return from GitHub and cleans the address before the call', async () => {
    const order: string[] = [];
    answers['/api/admin/github/connect'] = () => {
      order.push('call');
      return { github: STATUS };
    };
    expect(
      await finishGithubReport('?github=callback&code=c1&state=s1', () =>
        order.push('clean'),
      ),
    ).toBe(true);
    expect(order).toEqual(['clean', 'call']);
    expect(calls).toEqual([
      ['/api/admin/github/connect', { code: 'c1', state: 's1' }],
    ]);
    expect(githubReport.status).toEqual(STATUS);
    expect(toasts).toEqual(['Mit GitHub verbunden.']);
  });

  it('sends empty values for a return without them, and shows the refusal', async () => {
    answers['/api/admin/github/connect'] = () =>
      new Error('Die Verbindung mit GitHub ist abgelaufen.');
    const clean = vi.fn();
    await finishGithubReport('?github=callback', clean);
    expect(clean).toHaveBeenCalledOnce();
    expect(calls).toEqual([
      ['/api/admin/github/connect', { code: '', state: '' }],
    ]);
    expect(githubReport.notice).toBe(
      'Die Verbindung mit GitHub ist abgelaufen.',
    );
    expect(toasts).toEqual([]);
  });

  it('leaves any other address alone', async () => {
    const clean = vi.fn();
    expect(await finishGithubReport('?view=admin&code=x', clean)).toBe(false);
    expect(await finishGithubReport('', clean)).toBe(false);
    expect(clean).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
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
});
