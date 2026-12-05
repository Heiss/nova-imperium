import { describe, expect, it } from 'vitest';
import { testCtx } from '../../test-helpers.ts';

describe('playtime repository (#772)', () => {
  it('gives the first moment the journal recorded an action of a kind, null before the first', () => {
    const context = testCtx();
    expect(context.playtime.firstJournalAction('action')).toBeNull();
    const insert = context.db.prepare(
      `INSERT INTO round_events (round, at, recorded, kind, version, payload)
       VALUES (1, 1, ?, ?, 1, '{}')`,
    );
    insert.run(500, 'action');
    insert.run(300, 'action');
    insert.run(100, 'other');
    expect(context.playtime.firstJournalAction('action')).toBe(300);
    expect(context.playtime.firstJournalAction('other')).toBe(100);
    expect(context.playtime.firstJournalAction('none')).toBeNull();
  });
});
