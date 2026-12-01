// The error reports to GitHub in the tab „Fehler“ (#549): the state of the
// connection of the GitHub App as the server tells it (never a token), and
// the calls of its buttons. The admin goes to GitHub to connect the App and
// comes back to the game with `?github=callback&code=…&state=…`; that return
// is finished here and the address is cleaned at once, so the code stays in
// no history entry.

/** The state of the reports; the server's `ReportStatus`. */
export interface GithubStatus {
  configured: boolean;
  connected: { since: number; by: string | null } | null;
  auto: boolean;
}

export const githubReport = $state<{
  status: GithubStatus | null;
  /** The refusal of the last call, shown in the block. */
  notice: string | null;
}>({ status: null, notice: null });

interface Deps {
  api: (url: string, body?: unknown) => Promise<Record<string, unknown>>;
  toast: (msg: string) => void;
  /** Goes to an address outside the game (GitHub). */
  go: (url: string) => void;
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

/** „Mit GitHub verbinden“: to GitHub. */
export const startGithubReport = (): Promise<void> =>
  run(async () => {
    const answer = await call('/start');
    deps!.go(answer.url as string);
  });

/**
 * The return from GitHub: with `github=callback` in the address the
 * connection is finished. `clean` removes the code from the address before
 * the call, whatever its answer. True when it was such a return.
 */
export async function finishGithubReport(
  search: string,
  clean: () => void,
): Promise<boolean> {
  const params = new URLSearchParams(search);
  if (params.get('github') !== 'callback') return false;
  clean();
  await run(async () => {
    take(
      await call('/connect', {
        code: params.get('code') ?? '',
        state: params.get('state') ?? '',
      }),
    );
    deps!.toast('Mit GitHub verbunden.');
  });
  return true;
}

/** „Trennen“. */
export const disconnectGithubReport = (): Promise<void> =>
  run(async () => take(await call('/disconnect')));

/** „Fehler automatisch an GitHub melden“. */
export const autoGithubReport = (on: boolean): Promise<void> =>
  run(async () => take(await call('/auto', { on })));

/** „Jetzt an GitHub melden“: every kind of error that has something new. */
export const reportToGithub = (): Promise<void> =>
  run(async () => {
    const answer = await call('/report');
    deps!.toast(answer.msg as string);
  });
