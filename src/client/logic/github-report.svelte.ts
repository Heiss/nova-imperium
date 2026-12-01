// The error reports to GitHub in the tab „Fehler“ (#549): the state of the
// connection of the GitHub App as the server tells it (never a token), and
// the calls of its buttons. To connect, the admin types a code on github.com
// (device flow; owner, 2026-12-01); the page shows the code and asks the
// server, at the pace GitHub allows, until the connection is made.

/** The state of the reports; the server's `ReportStatus`. */
export interface GithubStatus {
  configured: boolean;
  connected: { since: number; by: string | null } | null;
  auto: boolean;
}

/** The code the admin types on GitHub, where, and until when. */
export interface GithubCode {
  code: string;
  url: string;
  until: number;
}

export const githubReport = $state<{
  status: GithubStatus | null;
  /** The refusal of the last call, shown in the block. */
  notice: string | null;
  /** While connecting: the code to type. */
  connecting: GithubCode | null;
}>({ status: null, notice: null, connecting: null });

interface Deps {
  api: (url: string, body?: unknown) => Promise<Record<string, unknown>>;
  toast: (msg: string) => void;
  /** Waits `ms` before the next poll. */
  wait: (ms: number) => Promise<void>;
}

let deps: Deps | null = null;

/** Hands the block the calls of the frame (once, by features/admin.ts). */
export const bindGithubReport = (given: Deps): void => {
  deps = given;
};

const call = (route: string, body: object = {}) =>
  deps!.api(`/api/admin/github${route}`, body);

/** A call of a button; its refusal stands in the block. */
async function run(work: () => Promise<void>): Promise<void> {
  githubReport.notice = null;
  try {
    await work();
  } catch (error) {
    githubReport.notice = (error as Error).message;
  }
}

const take = (answer: Record<string, unknown>): void => {
  githubReport.status = answer.github as GithubStatus;
};

/** The state, once the tab opens; nothing before the frame bound its calls. */
export const loadGithubReport = async (): Promise<void> => {
  if (deps) await run(async () => take(await call('')));
};

/** Asks the server until the admin typed the code: connected, refused or expired. */
async function poll(): Promise<void> {
  for (;;) {
    const answer = await call('/connect');
    if (typeof answer.wait !== 'number') {
      take(answer);
      deps!.toast('Mit GitHub verbunden.');
      return;
    }
    await deps!.wait(answer.wait);
  }
}

/** „Mit GitHub verbinden“: the code to type on GitHub, then the polls. */
export const startGithubReport = (): Promise<void> =>
  run(async () => {
    const answer = await call('/start');
    githubReport.connecting = answer as unknown as GithubCode;
    try {
      await poll();
    } finally {
      githubReport.connecting = null;
    }
  });

/** „Trennen“. */
export const disconnectGithubReport = (): Promise<void> =>
  run(async () => take(await call('/disconnect')));

/** „Fehler automatisch an GitHub melden“. */
export const autoGithubReport = (on: boolean): Promise<void> =>
  run(async () => take(await call('/auto', { on })));

/** „Jetzt an GitHub melden“: every kind of error that has something new. */
export const reportToGithub = (): Promise<void> =>
  run(async () => {
    try {
      const answer = await call('/report');
      deps!.toast(answer.msg as string);
    } catch (error) {
      // The refusal may be that the connection is gone (#561): the block
      // shows the state of now, so „Mit GitHub verbinden“ is offered again.
      take(await call('').catch(() => ({ github: githubReport.status })));
      throw error;
    }
  });
