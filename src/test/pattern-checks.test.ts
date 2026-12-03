// The checks of the older patterns (#546): each finds what its pattern
// forbids, only in the files it reads, and the ratchets of ratchets/ hold
// today's findings.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findAll,
  findIn,
  GERMAN,
  germanInSvelte,
  isProduction,
  main,
  PATTERNS,
  productionFiles,
  ratchets,
} from '../../scripts/pattern-checks.ts';
import { parseCounts } from '../../scripts/ratchet.ts';

/** The findings of pattern <number> in <code> as the file <file>. */
const count = (
  number: number,
  code: string,
  file = 'src/server/game/x.ts',
): number => findIn(file, code).get(number) ?? 0;

describe('pattern 2, texts apart from rules', () => {
  it('finds a string with a German letter or a German function word', () => {
    expect(count(2, "export const a = 'Flotte gestartet für dich';")).toBe(1);
    expect(count(2, "export const a = 'Die Flotte';")).toBe(0);
    expect(count(2, "export const a = 'Flotte und Schiffe';")).toBe(1);
    expect(count(2, 'export const a = `Größe ${1} und ${2} ist`;')).toBe(3);
    expect(count(2, "export const a = 'fleet sent';")).toBe(0);
    expect(GERMAN.test('Ändern')).toBe(true);
    expect(GERMAN.test('understand')).toBe(false);
  });

  it('reads no text file and no module name', () => {
    const code =
      "import x from './für.ts';\nexport * from './über.ts';\nexport const a = 'schön';";
    expect(count(2, code)).toBe(1);
    for (const file of [
      'src/features/sat/texts.de.ts',
      'src/features/sat/lexicon.de.ts',
      'src/core/hold-texts.ts',
      'src/core/lexicon/pages/battle.ts',
    ])
      expect(count(2, "export const a = 'schön';", file), file).toBe(0);
  });

  it('reads no migration, which is frozen, but every other file of the server (owner, 2026-12-02)', () => {
    const code = "export const a = 'Kampfbericht von der Schlacht';";
    expect(count(2, code, 'src/server/db/migrations/578/migrations.ts')).toBe(
      0,
    );
    expect(count(2, code, 'src/server/db/upgrades/x.ts')).toBe(1);
    expect(count(2, code, 'src/server/db/migration-files.ts')).toBe(1);
    expect(count(2, code, 'src/server/delete-account.ts')).toBe(1);
  });

  it('reads the Svelte files: markup, attribute values and script strings (owner, 2026-12-01)', () => {
    const svelte = [
      '<script lang="ts">',
      "  import Box from './Größe.svelte';",
      "  const title: string = 'Flotte gestartet für dich';",
      '  const tpl = `Größe ${1}`;',
      '</script>',
      '<!-- Ein Kommentar für niemanden -->',
      '<p title="Schließen">Die Flotte ist unterwegs</p>',
      '<Box label="fleet" />',
      '<p>fleet sent</p>',
    ].join('\n');
    // The string, the template, the attribute and the text; no import, no comment.
    expect(germanInSvelte(svelte)).toBe(4);
    expect(germanInSvelte('<p>fleet</p>')).toBe(0);
  });
});

describe('pattern 3, the economy', () => {
  it('finds every write to a stock', () => {
    for (const code of [
      'p.res.m -= 1;',
      'p.res.c += 2;',
      'p.res.d = 0;',
      'p.res[key] *= 2;',
      'p.res.m /= 2;',
      'p.res.m++;',
      '--p.res.d;',
      'p.res = { m: 0, c: 0, d: 0 };',
      'Object.assign(p.res, more);',
    ])
      expect(count(3, code), code).toBe(1);
  });

  it('finds no read, no other object and nothing in the economy or settle (owner, 2026-12-01)', () => {
    for (const code of [
      'const a = p.res.m + 1;',
      'p.cargo.m -= 1;',
      'res.m -= 1;',
      'if (p.res.m === 1) x();',
      'Object.assign(p.cargo, more);',
      'Object.keys(p.res);',
      'other.assign(p.res, more);',
      'p.res.m;',
      '!p.res.m;',
      'call();',
    ])
      expect(count(3, code), code).toBe(0);
    expect(count(3, 'p.res.m -= 1;', 'src/core/settle.ts')).toBe(0);
    expect(count(3, 'p.res.m -= 1;', 'src/core/economy.ts')).toBe(0);
    expect(count(3, 'p.res.m -= 1;', 'src/core/economy-more.ts')).toBe(1);
  });
});

describe('pattern 4, the missions', () => {
  it('finds a switch on the mission and a comparison with a mission name', () => {
    expect(count(4, "switch (f.mission) { case 'spy': break; }")).toBe(1);
    expect(count(4, 'switch (mission) { default: }')).toBe(1);
    expect(count(4, "if (f.mission === 'spy') x();")).toBe(1);
    expect(count(4, "if ('spy' !== mission) x();")).toBe(1);
    expect(count(4, "if (f.mission == 'spy' || mission != 'hold') x();")).toBe(
      2,
    );
  });

  it('finds no other switch or comparison, and nothing in the mission folders', () => {
    for (const code of [
      'switch (kind) { default: }',
      "if (f.kind === 'spy') x();",
      'if (f.mission === other) x();',
      "if (f.mission < 'spy') x();",
    ])
      expect(count(4, code), code).toBe(0);
    expect(
      count(
        4,
        "if (f.mission === 'spy') x();",
        'src/features/missions/spy/rules.ts',
      ),
    ).toBe(0);
  });
});

describe('pattern 5, the battle', () => {
  it('finds Math.random in the core and the features only', () => {
    const code =
      'export const a = Math.random() + Math.floor(1) + other.random;';
    expect(count(5, code, 'src/core/battle.ts')).toBe(1);
    expect(count(5, code, 'src/features/sat/entry.ts')).toBe(1);
    expect(count(5, code, 'src/server/game/x.ts')).toBe(0);
    expect(count(5, 'const r = random();', 'src/core/battle.ts')).toBe(0);
  });
});

describe('pattern 6, the places', () => {
  it('finds a place id built or read by hand', () => {
    for (const code of [
      "id.split('_');",
      'const id = `p${g}_${s}_${p}`;',
      'const ok = /p(\\d+)_(\\d+)/.test(id);',
    ])
      expect(count(6, code), code).toBe(1);
  });

  it('finds no other split, template or expression, and nothing in place.ts', () => {
    for (const code of [
      "id.split(':');",
      'id.split(sep);',
      'id.split();',
      'const id = `p${g}_${s}`;',
      'const ok = /\\d+:\\d+/.test(id);',
      'const ok = /a_b/.test(id);',
    ])
      expect(count(6, code), code).toBe(0);
    expect(count(6, "id.split('_');", 'src/core/place.ts')).toBe(0);
  });
});

describe('pattern 8, the store', () => {
  it('finds ctx.db and .prepare( outside the repositories and the migrations (owner, 2026-12-01)', () => {
    expect(count(8, 'ctx.db.prepare("SELECT 1").get();')).toBe(2);
    expect(count(8, 'this.ctx.db.exec("x");')).toBe(1);
    expect(count(8, 'other.db.exec("x"); ctx.repos.planets;')).toBe(0);
    expect(
      count(8, 'ctx.db.prepare("x");', 'src/server/db/repos/planets.ts'),
    ).toBe(0);
    expect(
      count(8, 'db.prepare("x");', 'src/server/db/migrations/1/m.ts'),
    ).toBe(0);
    // The rest of src/server/db is checked: the database itself too.
    expect(count(8, 'ctx.db.exec("x");', 'src/server/db/database.ts')).toBe(1);
    expect(count(8, 'db.prepare("x");', 'src/server/db/round-reset.ts')).toBe(
      1,
    );
  });
});

describe('the files the checks read', () => {
  let root: string;
  const putFile = (file: string, text: string): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'patterns-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('are the production files of src, Svelte files too, no tests, generated files or test helpers', () => {
    for (const file of [
      'src/core/a.ts',
      'src/core/a.test.ts',
      'src/test/b.ts',
      'src/features/index.gen.ts',
      'src/types.d.ts',
      'src/server/test-helpers.ts',
      'src/client/View.svelte',
      'src/test/catalog/Page.svelte',
      'src/server/game/c.ts',
    ])
      putFile(file, '');
    expect(productionFiles(root)).toEqual([
      'src/client/View.svelte',
      'src/core/a.ts',
      'src/server/game/c.ts',
    ]);
    expect(isProduction('src/core/x.svelte.ts')).toBe(true);
  });

  it('count a generated-looking file that git tracks: the name alone does not hide it', () => {
    putFile('src/core/hidden.gen.ts', '');
    putFile('src/core/made.gen.ts', '');
    expect(productionFiles(root, new Set())).toEqual([]);
    expect(productionFiles(root, new Set(['src/core/hidden.gen.ts']))).toEqual([
      'src/core/hidden.gen.ts',
    ]);
    expect(isProduction('src/a.gen.ts', new Set(['src/a.gen.ts']))).toBe(true);
    expect(isProduction('src/a.gen.ts')).toBe(false);
  });

  it('are read once for all patterns, and the command checks every ratchet', async () => {
    putFile(
      'src/core/battle.ts',
      "export const r = Math.random();\nexport const t = 'schön';\n",
    );
    putFile('src/server/game/x.ts', 'ctx.db.exec("x");\n');
    putFile('src/client/View.svelte', '<p>Schön</p>\n');
    putFile('src/client/Plain.svelte', '<p>fine</p>\n');
    expect(findAll(root)).toEqual(
      new Map([
        [
          2,
          new Map([
            ['src/client/View.svelte', 1],
            ['src/core/battle.ts', 1],
          ]),
        ],
        [3, new Map()],
        [4, new Map()],
        [5, new Map([['src/core/battle.ts', 1]])],
        [6, new Map()],
        [8, new Map([['src/server/game/x.ts', 1]])],
      ]),
    );
    for (const pattern of PATTERNS) putFile(pattern.file, '');
    const said: string[] = [];
    vi.spyOn(console, 'log').mockImplementation(
      (line: string) => void said.push(line),
    );
    vi.spyOn(console, 'error').mockImplementation(
      (line: string) => void said.push(line),
    );
    expect(await main(root, [], false)).toBe(1);
    expect(said.filter((line) => line.includes('allows 0'))).toHaveLength(4);
    expect(await main(root, ['--write'], false)).toBe(0);
    // --write never adds a line.
    expect(
      readFileSync(path.join(root, PATTERNS[0]!.file), 'utf8'),
    ).not.toContain('src/');
  });
});

describe('the ratchets of the patterns (#546)', () => {
  it("have one file per pattern in ratchets/, each with today's findings", () => {
    expect(PATTERNS.map((pattern) => pattern.number)).toEqual([
      2, 3, 4, 5, 6, 8,
    ]);
    const everything = findAll(process.cwd());
    for (const ratchet of ratchets()) {
      const number = PATTERNS.find(
        (pattern) => pattern.file === ratchet.file,
      )!.number;
      expect(
        parseCounts(readFileSync(ratchet.file, 'utf8'), ratchet.file),
        ratchet.file,
      ).toEqual(everything.get(number));
    }
  });
});
