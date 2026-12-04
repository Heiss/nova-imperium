// A lazy script that does not load (#482 D1, Q39): the 409 build check decides.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api.ts', () => ({ ['api']: vi.fn() }));
vi.mock('./error-log.ts', () => ({ reportError: vi.fn() }));
vi.mock('./maintenance.ts', () => ({ maintenanceText: vi.fn(() => null) }));
import { api } from './api.ts';
import { reportError } from './error-log.ts';
import { loadLazy } from './lazy.ts';
import { ApiError } from './logic/transport.ts';
import { maintenanceText } from './maintenance.ts';

const failure = new TypeError(
  'Failed to fetch dynamically imported module: /assets/LevelOverview.0123456789abcdef.js',
);
const lost = (): Promise<never> => Promise.reject(failure);

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(reportError).mockReset();
  vi.mocked(maintenanceText).mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe('a lazy script', () => {
  it('gives the module when it loads and asks the server nothing', async () => {
    expect(await loadLazy(() => Promise.resolve({ default: 1 }))).toEqual({
      default: 1,
    });
    expect(api).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
  });

  it('is of an older build when the server answers the check with the 409: nothing is reported, the module is null', async () => {
    vi.mocked(api).mockRejectedValue(
      new ApiError('Eine neue Version ist da.', null, 409),
    );
    expect(await loadLazy(lost)).toBeNull();
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('/api/account/policy');
    expect(reportError).not.toHaveBeenCalled();
  });

  it('has another cause when the server answers the check: the failure is reported to the error log as before', async () => {
    vi.mocked(api).mockResolvedValue({});
    expect(await loadLazy(lost)).toBeNull();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]![0]).toMatchObject({
      kind: 'rejection',
      message: `TypeError: ${failure.message}`,
    });
  });

  it.each([
    {
      cause: 'a refusal of another kind',
      error: new ApiError('Nein.', null, 400),
    },
    { cause: 'a failed server', error: new ApiError('Fehler', null, 500) },
    { cause: 'no connection', error: new TypeError('Failed to fetch') },
    {
      cause: 'no answer in time',
      error: new ApiError('Keine Antwort vom Server.', null),
    },
  ])(
    'has another cause when the check fails with $cause',
    async ({ error }) => {
      vi.mocked(api).mockRejectedValue(error);
      expect(await loadLazy(lost)).toBeNull();
      expect(reportError).toHaveBeenCalledTimes(1);
    },
  );

  it('reports nothing while the server is in maintenance: its banner says why', async () => {
    vi.mocked(maintenanceText).mockReturnValue('Wartung.');
    vi.mocked(api).mockRejectedValue(new Error('Wartung.'));
    expect(await loadLazy(lost)).toBeNull();
    expect(reportError).not.toHaveBeenCalled();
  });

  it('tells the view of a failure with another cause, and not of an older build', async () => {
    const failed = vi.fn();
    vi.mocked(api).mockRejectedValue(
      new ApiError('Eine neue Version ist da.', null, 409),
    );
    expect(await loadLazy(lost, failed)).toBeNull();
    expect(failed).not.toHaveBeenCalled();
    vi.mocked(api).mockResolvedValue({});
    expect(await loadLazy(lost, failed)).toBeNull();
    expect(failed).toHaveBeenCalledTimes(1);
    // Also while the server is in maintenance: the view still says it did not load.
    vi.mocked(maintenanceText).mockReturnValue('Wartung.');
    expect(await loadLazy(lost, failed)).toBeNull();
    expect(failed).toHaveBeenCalledTimes(2);
    expect(await loadLazy(() => Promise.resolve(1), failed)).toBe(1);
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it('keeps no failure: the next try loads again', async () => {
    vi.mocked(api).mockResolvedValue({});
    const load = vi
      .fn<() => Promise<{ default: number }>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ default: 2 });
    expect(await loadLazy(load)).toBeNull();
    expect(await loadLazy(load)).toEqual({ default: 2 });
  });
});
