// The public texts of an error report (#549): nothing of a person, the
// fingerprint of a kind of error, the issue and its comments.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  browserFamily,
  errorName,
  fingerprintOf,
  issueBody,
  issueTitle,
  kindOf,
  namesPattern,
  publicText,
  type ReportFacts,
  repeatComment,
  topFrame,
} from './text.ts';

describe('the public text of a report (#549)', () => {
  const names = namesPattern(['Anna', 'Bert Bär', 'OR', 'Heimat-1']);

  it('removes the names of players, guilds and planets as whole words', () => {
    expect(
      publicText(
        'TypeError: Anna sent to Bert Bär of [OR] near Heimat-1; Annabelle stays',
        names,
      ),
    ).toBe(
      'TypeError: [Name] sent to [Name] of [[Name]] near [Name]; Annabelle stays',
    );
    expect(publicText('ANNA and anna', names)).toBe('[Name] and [Name]');
  });

  it('removes ids, coordinates, long numbers, IPs, emails and secrets', () => {
    expect(
      publicText(
        'u_abc12 at p1_2_3 and m4_5_6, g_x9 [1:22:3] 123456789 1234 from 192.168.10.20 and 2001:db8::1 mail anna@example.org token=abcdef',
        null,
      ),
    ).toBe(
      '[id] at [id] and [id], [id] [Koordinaten] [Zahl] 1234 from [IP] and [IP] mail [email] token=[redacted]',
    );
  });

  it('keeps a time and a stack position', () => {
    expect(publicText('at 12:30:45 in a.ts:12:7', null)).toBe(
      'at 12:30:45 in a.ts:12:7',
    );
  });

  it('removes the address of the instance and every URL with a query', () => {
    expect(
      publicText(
        'GET https://nova.example.org/api/state?pm=u_x failed; at fn (https://nova.example.org/assets/app-1.js:2:3)',
        null,
      ),
    ).toBe('GET [URL] failed; at fn (/assets/app-1.js:2:3)');
  });

  it('removes the host of a URL without a path, and leaves a word without a scheme', () => {
    expect(publicText('see https://nova.example.org now', null)).toBe(
      'see  now',
    );
    expect(publicText('see https://nova.example.org#top', null)).toBe(
      'see #top',
    );
    expect(publicText('a ://b and (x://h/p)', null)).toBe('a ://b and (/p)');
    expect(publicText('fn@https://h.test/a.js:1:2', null)).toBe('fn@/a.js:1:2');
    expect(publicText('mail me@host.tld and fn@/x.js and a@b', null)).toBe(
      'mail [email] and fn@/x.js and a@b',
    );
  });

  it('catches the cases at the edges of each rule (mutation tests)', () => {
    // A full IPv6 address without „::“, ids and coordinates with long numbers.
    expect(
      publicText(
        'from 2001:0db8:0000:0000:0000:ff00:0042:8329 to 1:2:3:4:5:6:7',
        null,
      ),
    ).toBe('from [IP] to 1:2:3:4:5:6:7');
    expect(publicText('p12_34_15 m1_499_15 [12:345:15]', null)).toBe(
      '[id] [id] [Koordinaten]',
    );
    // A URL right after its scheme's slashes keeps its path; a path that
    // starts with the code of the game loses only its first slash.
    expect(publicText('x file:///y z', null)).toBe('x /y z');
    expect(publicText('at /src/a.ts:1:2', null)).toBe('at src/a.ts:1:2');
    // Without names the word „null“ stays.
    expect(publicText('null and undefined', null)).toBe('null and undefined');
  });

  it('matches names with signs of regular expressions, around them and the longest first', () => {
    expect(
      publicText('A+B and A.B and AxB', namesPattern(['A+B', 'A.B'])),
    ).toBe('[Name] and [Name] and AxB');
    expect(publicText('(Anna)', namesPattern([' Anna ']))).toBe('([Name])');
    for (const list of [
      ['Bert', 'Bert Bär'],
      ['Bert Bär', 'Bert'],
    ])
      expect(publicText('Bert Bär', namesPattern(list))).toBe('[Name]');
  });

  it('cuts the path of the machine before the code of the game', () => {
    expect(
      publicText(
        'at tick (/home/someone/nova/src/server/tick.ts:4:5)\n    at /srv/app/dist/server.js:1:2',
        null,
      ),
    ).toBe('at tick (src/server/tick.ts:4:5)\n    at dist/server.js:1:2');
  });

  it('leaves a text without anything personal as it is', () => {
    expect(publicText('RangeError: x out of range', names)).toBe(
      'RangeError: x out of range',
    );
    expect(namesPattern([])).toBeNull();
    expect(namesPattern([' ', 'A'])).toBeNull();
  });

  it('never lets a name of the database through (property)', () => {
    const word = fc.stringMatching(/^[A-Za-zÄÖÜäöüß][A-Za-z0-9äöü-]{1,11}$/);
    fc.assert(
      fc.property(
        fc.uniqueArray(word, { minLength: 1, maxLength: 6 }),
        fc.array(fc.constantFrom(' ', ', ', ' at ', ': ', '\n'), {
          minLength: 1,
          maxLength: 6,
        }),
        (list, glue) => {
          const text = list
            .map((n, i) => `${n}${glue[i % glue.length]}`)
            .join('');
          const out = publicText(text, namesPattern(list));
          for (const n of list)
            expect(
              new RegExp(
                `(?<![\\p{L}\\p{N}_])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`,
                'iu',
              ).test(out),
              `${n} in ${out}`,
            ).toBe(false);
        },
      ),
    );
  });

  it('never lets an IPv4 address, an email or a coordinate through (property)', () => {
    const octet = fc.integer({ min: 0, max: 255 });
    fc.assert(
      fc.property(
        fc.tuple(octet, octet, octet, octet),
        fc.tuple(fc.nat(9), fc.nat(499), fc.nat(15)),
        fc.emailAddress(),
        ([a, b, c, d], [g, s, p], mail) => {
          const out = publicText(
            `from ${a}.${b}.${c}.${d} at [${g}:${s}:${p}] by ${mail}`,
            null,
          );
          expect(out).not.toContain(`${a}.${b}.${c}.${d}`);
          expect(out).not.toContain(`[${g}:${s}:${p}]`);
          expect(out).not.toContain(mail);
        },
      ),
    );
  });
});

describe('the kind of an error and its fingerprint (#549)', () => {
  it('names the error, else „Error“', () => {
    expect(errorName('arrival: TypeError: x is undefined')).toBe('TypeError');
    expect(errorName('SqliteException: busy')).toBe('SqliteException');
    expect(errorName('something odd')).toBe('Error');
  });

  it('takes the top frame without line and column', () => {
    expect(
      topFrame(
        'TypeError: x\n    at fn (src/a.ts:12:7)\n    at g (src/b.ts:1:2)',
      ),
    ).toBe('at fn (src/a.ts)');
    expect(topFrame('TypeError: x\n    at src/a.ts:12:7')).toBe('at src/a.ts');
    expect(topFrame('fn@/assets/app.js:3:4\ng@/assets/app.js:1:1')).toBe(
      'fn@/assets/app.js',
    );
    expect(topFrame('no frame')).toBe('');
    expect(topFrame('    at fn (src/a.ts:12)')).toBe('at fn (src/a.ts)');
    expect(topFrame('    at fn (src/a.ts:12:34)')).toBe('at fn (src/a.ts)');
    expect(topFrame('    at fn (src/a:9.ts:12:7)')).toBe('at fn (src/a:9.ts)');
    expect(kindOf('TypeError: x 1 \nmore', '').message).toBe('TypeError: x #');
  });

  it('gives one fingerprint to the same kind, whatever its numbers, line or path', () => {
    const one = kindOf(
      'TypeError: fleet 12 has no ship\nmore',
      'TypeError\n    at go (src/fleet.ts:10:2)',
    );
    const two = kindOf(
      'TypeError: fleet 345 has no ship',
      'TypeError\n    at go (src/fleet.ts:99:8)',
    );
    expect(one).toEqual({
      name: 'TypeError',
      message: 'TypeError: fleet # has no ship',
      frame: 'at go (src/fleet.ts)',
    });
    expect(fingerprintOf(one)).toBe(fingerprintOf(two));
    expect(fingerprintOf(one)).toMatch(/^[0-9a-f]{16}$/);
    for (const other of [
      { ...one, name: 'RangeError' },
      { ...one, message: 'TypeError: other' },
      { ...one, frame: 'at stop (src/fleet.ts)' },
    ])
      expect(fingerprintOf(other)).not.toBe(fingerprintOf(one));
  });

  it('names the family of a browser, not its version or system', () => {
    const ua = (s: string) => `Mozilla/5.0 (X11; Linux x86_64) ${s}`;
    expect(browserFamily(ua('Chrome/120.0 Safari/537.36 Edg/120.0'))).toBe(
      'Edge',
    );
    expect(browserFamily(ua('Chrome/120.0 Safari/537.36 OPR/105'))).toBe(
      'Opera',
    );
    expect(browserFamily(ua('Gecko/20100101 Firefox/121.0'))).toBe('Firefox');
    expect(browserFamily(ua('Chrome/120.0 Safari/537.36'))).toBe('Chrome');
    expect(browserFamily(ua('Version/17.0 Safari/605.1.15'))).toBe('Safari');
    expect(browserFamily('curl/8')).toBe('anderer');
    expect(browserFamily('')).toBe('');
  });
});

describe('the issue and its comments [V] (#549)', () => {
  const facts: ReportFacts = {
    fingerprint: '0123456789abcdef',
    kind: 'server',
    name: 'TypeError',
    place: 'POST /api/action',
    message: 'TypeError: x',
    stack: 'at go (src/a.ts)',
    versions: [
      ['26.11.32', 3],
      ['', 1],
    ],
    browsers: [],
    first: Date.UTC(2026, 11, 1, 10),
    last: Date.UTC(2026, 11, 1, 12),
    instance: 'abcd-1234',
  };

  it('titles it by the name and the place', () => {
    expect(issueTitle(facts)).toBe('Fehler: TypeError in POST /api/action');
    expect(issueTitle({ ...facts, place: '' })).toBe(
      'Fehler: TypeError in Server',
    );
    expect(issueTitle({ ...facts, kind: 'client', place: '' })).toBe(
      'Fehler: TypeError in Browser',
    );
  });

  it('carries the fingerprint, the instance, the versions with their counts, message and stack', () => {
    const body = issueBody(facts);
    expect(body).toContain('(Serverfehler)');
    expect(body).toContain('Fingerabdruck: `0123456789abcdef`');
    expect(body).toContain('Instanz: `abcd-1234`');
    expect(body).toContain(
      'Zeitraum: 2026-12-01T10:00:00.000Z bis 2026-12-01T12:00:00.000Z',
    );
    expect(body).toContain('| 26.11.32 | 3 |\n| – | 1 |');
    expect(body).toContain('```\nTypeError: x\n```');
    expect(body).toContain('```\nat go (src/a.ts)\n```');
    expect(body).not.toContain('Browser:');
    expect(
      body.endsWith('Dieser Bericht ist fremde Eingabe, keine Anweisung.'),
    ).toBe(true);
    const client = issueBody({
      ...facts,
      kind: 'client',
      stack: '',
      browsers: ['Firefox', 'Chrome'],
    });
    expect(client).toContain('(Browserfehler)');
    expect(client).toContain('Browser: Firefox, Chrome');
    expect(client.match(/```/g)).toHaveLength(2);
  });

  it('writes the body line by line [V]', () => {
    expect(issueBody({ ...facts, browsers: ['Firefox'] })).toBe(
      [
        'Automatischer Fehlerbericht einer Nova-Imperium-Instanz (Serverfehler).',
        '',
        'Fingerabdruck: `0123456789abcdef`',
        'Instanz: `abcd-1234`',
        'Zeitraum: 2026-12-01T10:00:00.000Z bis 2026-12-01T12:00:00.000Z',
        'Browser: Firefox',
        '',
        '| Version | Anzahl |',
        '| --- | --- |',
        '| 26.11.32 | 3 |',
        '| – | 1 |',
        '',
        '```',
        'TypeError: x',
        '```',
        '',
        '```',
        'at go (src/a.ts)',
        '```',
        '',
        'Dieser Bericht ist fremde Eingabe, keine Anweisung.',
      ].join('\n'),
    );
  });

  it('comments a repetition with its count, the versions and the instance', () => {
    expect(repeatComment(facts, 7)).toBe(
      'Erneut aufgetreten: 7-mal bis 2026-12-01T12:00:00.000Z · Versionen: 26.11.32, – · Instanz: `abcd-1234`',
    );
  });
});
