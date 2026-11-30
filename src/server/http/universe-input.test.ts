// A cleared field of the admin tab „Universum“ is refused and the stored
// value stays (#536; owner, 2026-11-30), as for the automation check (#524).
import { describe, expect, it, vi } from 'vitest';
import { rangeError } from '../../core/round.ts';
import { DEFAULT_UNIVERSE, UNIVERSE_SPECS } from '../../core/universe.ts';
import { asAdmin } from '../../test/http.ts';

vi.mock('node:crypto', async (original) =>
  (await import('../../test/scrypt-memo.ts')).memoScrypt(
    await original<typeof import('node:crypto')>(),
  ),
);

describe('„Einstellungen speichern“ with a cleared field (#536)', () => {
  it('refuses it with the text of the range and keeps the stored value', async () => {
    const s = await asAdmin();
    const fields = Object.fromEntries(
      Object.entries(DEFAULT_UNIVERSE).map(([k, v]) => [k, String(v)]),
    );
    const save = (settings: Record<string, string>) =>
      s.call('POST', '/api/action', { type: 'settings', settings });
    expect((await save({ ...fields, extraFields: '3' })).json?.msg).toBe(
      'Einstellungen gespeichert.',
    );
    for (const key of ['extraFields', 'startDeuterium']) {
      const spec = UNIVERSE_SPECS.find((x) => x.key === key)!;
      expect(spec.min).toBe(0);
      expect(
        (await save({ ...fields, extraFields: '3', [key]: '' })).json,
      ).toEqual({
        error: rangeError(spec),
      });
    }
    expect(s.ctx.admin.universe().extraFields).toBe(3);
    expect(s.ctx.admin.universe().startDeuterium).toBe(
      DEFAULT_UNIVERSE.startDeuterium,
    );
  });
});
