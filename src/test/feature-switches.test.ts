// Feature switches enforced (owner, 2026-12-01, #579;
// okf/ops/feature-switches.md). The test names no feature: every switch of
// the round settings gates at least one action, mission, view or page, or
// blocks a part of an action or a view that its setting declares (a switch
// of a rule, `blocks`); every view and Lexicanum page is bound to a switch
// or stands on a list of src/core/core-features.ts.
import { describe, expect, it } from 'vitest';
import { AWAITING_SWITCH, CORE } from '../core/core-features.ts';
import { PAGES } from '../core/lexicon/pages/index.ts';
import { MISSION } from '../core/catalog.ts';
import { missionRules } from '../core/missions.ts';
import { ROUND_SETTINGS, SWITCH_NAMES } from '../core/round.ts';
import { CLIENT_VIEWS } from '../client/views/views.gen.ts';
import type { ClientView } from '../client/views/contract.ts';
import { SERVER_FEATURES } from '../server/features.gen.ts';
import { assembleActions } from '../server/game/assemble.ts';
import { ACTIONS } from '../server/game/dispatch.ts';

const VIEWS: readonly ClientView[] = CLIENT_VIEWS.flatMap(
  ([, list]): readonly ClientView[] => list,
);

const names = (bound: string | readonly string[] | undefined): string[] =>
  bound === undefined ? [] : typeof bound === 'string' ? [bound] : [...bound];

/** The parts a switch of a rule declares it blocks while off (#579). */
const BLOCKS = ROUND_SETTINGS.flatMap((s) =>
  s.kind === 'number'
    ? (s.blocks ?? []).map((b) => ({ name: s.name, ...b }))
    : [],
);

/** Every gate as [switch, what]: actions, missions, views, pages and blocks. */
function gates(): [string, string][] {
  const { gates: actions } = assembleActions({}, SERVER_FEATURES);
  return [
    ...[...actions].map(([type, g]): [string, string] => [
      g.name,
      `action ${type}`,
    ]),
    ...Object.keys(MISSION).flatMap((m): [string, string][] => {
      const own = missionRules(m)?.switch;
      return own ? [[own.name, `mission ${m}`]] : [];
    }),
    ...VIEWS.flatMap((v) =>
      names(v.switch).map((n): [string, string] => [n, `view ${v.key}`]),
    ),
    ...PAGES.flatMap((p) =>
      names(p.switch).map((n): [string, string] => [n, `page ${p.id}`]),
    ),
    ...BLOCKS.map((b): [string, string] => [b.name, `${b.in}: ${b.part}`]),
  ];
}

/** What each switch gates, by its name. */
function gated(): Map<string, string[]> {
  const found = new Map<string, string[]>(SWITCH_NAMES.map((n) => [n, []]));
  for (const [name, what] of gates()) found.get(name)?.push(what);
  return found;
}

describe('every switch of the round settings (#579)', () => {
  it('gates at least one action or view, or blocks a part of one', () => {
    expect(SWITCH_NAMES.length).toBeGreaterThan(5);
    const found = gated();
    expect(
      SWITCH_NAMES.filter((n) => !found.get(n)!.length).map(
        (n) => `switch ${n} gates no action and no view`,
      ),
    ).toEqual([]);
  });

  it('blocks only parts of actions and views that exist, of a switch', () => {
    expect(BLOCKS.length).toBeGreaterThan(4);
    const views = new Set(VIEWS.map((v) => v.key));
    for (const b of BLOCKS) {
      expect(SWITCH_NAMES, b.name).toContain(b.name);
      expect(b.part.length, b.name).toBeGreaterThan(5);
      const [kind, target] = b.in.split(':');
      if (kind === 'action')
        expect(Object.keys(ACTIONS), b.in).toContain(target);
      else if (kind === 'view') expect([...views], b.in).toContain(target);
      else expect(b.in).toBe('frame');
    }
  });

  it('is a switch of `switchSetting` (live, „An“/„Aus“) or a switch of the registry', () => {
    for (const s of ROUND_SETTINGS.filter((x) => SWITCH_NAMES.includes(x.name)))
      if (s.kind === 'number')
        expect(
          { live: s.live, choices: s.choices, min: s.min, max: s.max },
          s.name,
        ).toEqual({
          live: true,
          choices: [
            { value: 1, label: 'An' },
            { value: 0, label: 'Aus' },
          ],
          min: 0,
          max: 1,
        });
      else expect(s.kind, s.name).toBe('switch');
  });

  it('leaves no live on/off setting outside `switchSetting`', () => {
    const onOff = ROUND_SETTINGS.filter(
      (s) =>
        s.kind === 'number' &&
        s.choices?.length === 2 &&
        s.choices.every((c) => c.label === 'An' || c.label === 'Aus'),
    ).map((s) => s.name);
    expect(onOff.filter((n) => !SWITCH_NAMES.includes(n))).toEqual([]);
  });
});

describe('every view and Lexicanum page (#579)', () => {
  const listed = (list: {
    views: readonly string[];
    pages: readonly string[];
  }) => [...list.views, ...list.pages];

  it('is bound to a switch or stands on a list of the core or of the features waiting for one', () => {
    const views = VIEWS.filter(
      (v) =>
        !v.switch &&
        ![...CORE.views, ...AWAITING_SWITCH.views].includes(v.key as never),
    ).map((v) => `view ${v.key}: no switch (feature-switches.md)`);
    const pages = PAGES.filter(
      (p) =>
        !p.switch &&
        ![...CORE.pages, ...AWAITING_SWITCH.pages].includes(p.id as never),
    ).map((p) => `page ${p.id}: no switch (feature-switches.md)`);
    expect([...views, ...pages]).toEqual([]);
  });

  it('binds only switches of the registry, and a bound one stands on no list', () => {
    for (const item of [...VIEWS, ...PAGES]) {
      const id = 'key' in item ? item.key : item.id;
      for (const name of names(item.switch))
        expect(SWITCH_NAMES, `${id}: ${name}`).toContain(name);
      if (item.switch)
        expect([...listed(CORE), ...listed(AWAITING_SWITCH)], id).not.toContain(
          id,
        );
    }
  });

  it('keeps lists of views and pages that exist, each once', () => {
    const keys = VIEWS.map((v) => v.key);
    const ids = PAGES.map((p) => p.id);
    for (const list of [CORE, AWAITING_SWITCH]) {
      for (const key of list.views) expect(keys, key).toContain(key);
      for (const id of list.pages) expect(ids, id).toContain(id);
    }
    const all = [...listed(CORE), ...listed(AWAITING_SWITCH)];
    expect(new Set(all).size).toBe(all.length);
  });
});
