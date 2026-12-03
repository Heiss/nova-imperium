// The guard of the tests asks the backfill of #578 about every report a test
// writes (test-helpers.ts): a kind of report that names a player and that the
// backfill would not give that player as a participant fails the test that
// writes it, so the old reports of that kind do not stay behind when the
// account is deleted (review of #590). One kind the backfill knows, one it
// does not.
import { describe, expect, it } from 'vitest';
import { addUser, NEW_REPORT_KINDS, testCtx } from './test-helpers.ts';

const report = (title: string, text: string, participants: string[]) => ({
  id: 'r1',
  time: 1,
  type: 'info' as const,
  title,
  text,
  participants,
});

describe('the backfill of the report participants, asked by the test guard (#578)', () => {
  it('lets a report of a kind the backfill knows pass', () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna');
    const bert = addUser(context, 'Bert');
    expect(() =>
      context.reports.addReport(
        anna.id,
        report(
          'Einladung zum Verbandsangriff [1:1:4]',
          'Bert lädt dich zu einem Verbandsangriff auf [1:1:4] ein.',
          [bert.id],
        ),
        10,
      ),
    ).not.toThrow();
  });

  it('refuses a report that names a player in a kind the backfill does not know', () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna');
    const bert = addUser(context, 'Bert');
    expect(() =>
      context.reports.addReport(
        anna.id,
        report('Ein neuer Bericht', 'Bert grüßt dich.', [bert.id]),
        10,
      ),
    ).toThrow(/would not record them as a participant/);
  });

  it('lets a kind that is listed as new pass, whatever the backfill knows', () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna');
    const bert = addUser(context, 'Bert');
    NEW_REPORT_KINDS.push('Ein neuer Bericht');
    try {
      expect(() =>
        context.reports.addReport(
          anna.id,
          report('Ein neuer Bericht', 'Bert grüßt dich.', [bert.id]),
          10,
        ),
      ).not.toThrow();
    } finally {
      NEW_REPORT_KINDS.pop();
    }
  });

  it('leaves the reports of the test as they were: nothing of the check stays stored', () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna');
    const bert = addUser(context, 'Bert');
    context.reports.addReport(
      anna.id,
      report(
        'Wache unterwegs [1:1:4]',
        'Bert schickt eine Wache zu Heim [1:1:4].',
        [bert.id],
      ),
      10,
    );
    expect(context.reports.ofPlayer(anna.id)).toHaveLength(1);
  });
});
