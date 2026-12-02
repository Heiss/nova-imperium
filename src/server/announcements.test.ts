// The name of a deleted account in the admin's server messages (#590).
import { describe, expect, it } from 'vitest';
import fastCheck from 'fast-check';
import {
  ANNOUNCEMENT_TITLE,
  ANNOUNCEMENT_TOPIC,
  forgetNameInAnnouncements,
  withoutName,
} from './announcements.ts';
import { DELETED_PLAYER } from '../core/round-report.ts';
import { addUser, testCtx } from './test-helpers.ts';

describe('withoutName (#590)', () => {
  it('replaces the name as a whole word', () => {
    const cases: [string, string][] = [
      ['Anna', DELETED_PLAYER],
      ['Grüße an Anna!', `Grüße an ${DELETED_PLAYER}!`],
      [
        'Anna, Bert und Anna.',
        `${DELETED_PLAYER}, Bert und ${DELETED_PLAYER}.`,
      ],
      ['(Anna)', `(${DELETED_PLAYER})`],
      ['Annabell', 'Annabell'],
      ['MarAnna', 'MarAnna'],
      ['Anna_1', 'Anna_1'],
      ['Anna2', 'Anna2'],
      ['ÄAnna', 'ÄAnna'],
      ['Annaé', 'Annaé'],
      ['anna und ANNA', `${DELETED_PLAYER} und ${DELETED_PLAYER}`],
      ['AnnaAnna Anna', `AnnaAnna ${DELETED_PLAYER}`],
      ['', ''],
    ];
    for (const [text, result] of cases)
      expect(withoutName(text, 'Anna')).toBe(result);
  });

  it('takes a name with signs of a pattern literally', () => {
    expect(withoutName('Gruß an x.y* und xay', 'x.y*')).toBe(
      `Gruß an ${DELETED_PLAYER} und xay`,
    );
    expect(withoutName('aa aaa', 'aa')).toBe(`${DELETED_PLAYER} aaa`);
  });

  it('replaces the name by the rule of the names, whatever its case (#618)', () => {
    // Two names are one name when their `nameKey` is the same, so a server
    // message that says „anna“ or „ANNA“ names the account „Anna“ [V].
    expect(withoutName('Grüße an anna und ANNA!', 'Anna')).toBe(
      `Grüße an ${DELETED_PLAYER} und ${DELETED_PLAYER}!`,
    );
    expect(withoutName('STRASSE und Straße', 'Straße')).toBe(
      `${DELETED_PLAYER} und ${DELETED_PLAYER}`,
    );
    expect(withoutName('ÉMILE, émile', 'Émile')).toBe(
      `${DELETED_PLAYER}, ${DELETED_PLAYER}`,
    );
    // Still whole words only, and another name stays.
    expect(withoutName('annabell ANNAS Anna2 Marianna', 'Anna')).toBe(
      'annabell ANNAS Anna2 Marianna',
    );
  });

  it('reads letters with their marks, a hidden character, and a match inside a letter', () => {
    // A letter and its combining mark are one: „É“ is „E“ and the acute.
    expect(withoutName('Hallo E\u0301mile!', 'Émile')).toBe(
      `Hallo ${DELETED_PLAYER}!`,
    );
    // A hidden character in or before the name goes with the name or stays
    // before it, one after it stays after it.
    expect(withoutName('An\u200Bna und Bert', 'Anna')).toBe(
      `${DELETED_PLAYER} und Bert`,
    );
    expect(withoutName('\u200BAnna', 'Anna')).toBe(`\u200B${DELETED_PLAYER}`);
    expect(withoutName('Anna\u200B und Bert', 'Anna')).toBe(
      `${DELETED_PLAYER}\u200B und Bert`,
    );
    // The key of „ß“ is „SS“: a name that ends or starts inside it is no match.
    expect(withoutName('ß ist ein Zeichen', 's')).toBe('ß ist ein Zeichen');
    expect(withoutName('Straße', 'Stras')).toBe('Straße');
  });

  it('replaces a match once when the name overlaps itself', () => {
    // „a-a“ stands twice in „a-a-a“, sharing the middle „a“: the second match
    // starts inside the replaced one and is left alone.
    expect(withoutName('a-a-a', 'a-a')).toBe(`${DELETED_PLAYER}-a`);
  });

  it('leaves a text without the name alone, and an empty name changes nothing', () => {
    fastCheck.assert(
      fastCheck.property(fastCheck.string(), (text) => {
        expect(withoutName(text, '')).toBe(text);
        const without = text.replaceAll(/q/gi, '');
        expect(withoutName(without, 'Q')).toBe(without);
      }),
    );
  });
});

describe('forgetNameInAnnouncements (#590)', () => {
  const setup = () => {
    const context = testCtx();
    const anna = addUser(context, 'Anna');
    context.db
      .prepare("INSERT INTO push_subscriptions VALUES ('e', ?, 'k', 'a')")
      .run(anna.id);
    let sequence = 0;
    const report = (id: string, body: string): void => {
      context.db
        .prepare(
          "INSERT INTO reports (id, user_id, time, seq, type, title, body) VALUES (?, ?, 1, ?, 'info', ?, ?)",
        )
        .run(id, anna.id, ++sequence, ANNOUNCEMENT_TITLE, body);
    };
    const task = (name: string, body: string): void => {
      context.db
        .prepare(
          "INSERT INTO push_jobs (endpoint, kind, event_key, due, retry_at, body, topic) VALUES ('e', 'announcement', ?, 0, 0, ?, ?)",
        )
        .run(name, body, ANNOUNCEMENT_TOPIC);
    };
    const bodyOf = (id: string): string =>
      (
        context.db.prepare('SELECT body FROM reports WHERE id = ?').get(id) as {
          body: string;
        }
      ).body;
    const changes = (): number =>
      (context.db.prepare('SELECT total_changes() AS n').get() as { n: number })
        .n;
    return { context: context, report, task: task, bodyOf, changes };
  };

  it('rewrites the text of a report and the body of a waiting push that name the account', () => {
    const { context: context, report, task: task, bodyOf } = setup();
    report('named', '{"text": "Hallo Anna!", "x": 1}');
    task('k1', 'Servernachricht: Hallo Anna!');
    forgetNameInAnnouncements(context.announcements, 'Anna');
    expect(JSON.parse(bodyOf('named'))).toEqual({
      text: `Hallo ${DELETED_PLAYER}!`,
      ['x']: 1,
    });
    expect(context.db.prepare('SELECT body FROM push_jobs').get()).toEqual({
      body: `Servernachricht: Hallo ${DELETED_PLAYER}!`,
    });
  });

  it('finds the name in any case in a report and in a waiting push (#618)', () => {
    const { context: context, report, task: task, bodyOf } = setup();
    report('lower', '{"text": "Hallo anna und ANNA"}');
    task('k3', 'Servernachricht: Hallo ANNA');
    forgetNameInAnnouncements(context.announcements, 'Anna');
    expect(JSON.parse(bodyOf('lower'))).toEqual({
      text: `Hallo ${DELETED_PLAYER} und ${DELETED_PLAYER}`,
    });
    expect(context.db.prepare('SELECT body FROM push_jobs').get()).toEqual({
      body: `Servernachricht: Hallo ${DELETED_PLAYER}`,
    });
  });

  it('does not write a report or a push in which the name is only part of a word', () => {
    const { context: context, report, task: task, bodyOf, changes } = setup();
    report('part', '{"text": "Annabell grüßt"}');
    task('k2', 'Servernachricht: Annabell grüßt');
    const before = changes();
    forgetNameInAnnouncements(context.announcements, 'Anna');
    expect(changes()).toBe(before);
    expect(bodyOf('part')).toBe('{"text": "Annabell grüßt"}');
  });

  it('skips a report without a text, even when the name stands elsewhere in it', () => {
    const { context: context, report, bodyOf, changes } = setup();
    report('notext', '{"note": "Anna"}');
    report('number', '{"text": 5, "note": "Anna"}');
    const before = changes();
    expect(() =>
      forgetNameInAnnouncements(context.announcements, 'Anna'),
    ).not.toThrow();
    expect(changes()).toBe(before);
    expect(bodyOf('notext')).toBe('{"note": "Anna"}');
    expect(bodyOf('number')).toBe('{"text": 5, "note": "Anna"}');
  });
});
