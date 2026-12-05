// The stage control and the brake of #468 (S1; owner, 2026-11-28, decisions
// 3, 5 and 6 and the comment on the messages): the stage in the player record,
// the report when a brake is switched on, the brake of the game actions and
// the server-wide settings of the tab „Automatisierung“.
import { describe, expect, it, vi } from 'vitest';
import { BRAKE_REFUSAL, BRAKE_REPORT } from '../../core/bot-brake.ts';
import { asAdmin, start } from '../../test/http.ts';
import { runAction } from '../game/dispatch.ts';
import { botHints } from '../../core/bot-hints.ts';
import { addPlanet, addUser, type TestCtx } from '../test-helpers.ts';
import { stateFor } from '../game/state.ts';
import type { GameState } from '../../core/state.ts';

/** The settings of the tab as the state of `uid` carries them. */
const shown = (ctx: TestCtx, uid: string) =>
  (stateFor(ctx, ctx.players.get(uid)!) as GameState).botSettings;

vi.mock('node:crypto', async (original) =>
  (await import('../../test/scrypt-memo.ts')).memoScrypt(
    await original<typeof import('node:crypto')>(),
  ),
);

const TEXT = 'Zu viele Aktionen in kurzer Zeit. Bitte warte einen Moment.';
const HOUR = 3600000;

type Admin = Awaited<ReturnType<typeof asAdmin>>;

async function world() {
  const s = await asAdmin();
  addUser(s.ctx, 'Lea');
  addPlanet(s.ctx, 'u_Lea');
  return s;
}

const stageTo = (s: Admin, stage: number) =>
  s.call('POST', '/api/admin/bot-check', { player: 'u_Lea', stage });

const told = (s: Admin, on: boolean) =>
  s.ctx.admin.putSettings([['botBrakeMessage', on ? 1 : 0]]);

const reports = (s: Admin) =>
  s.ctx.reports
    .ofPlayer('u_Lea')
    .filter((r) => r.text === BRAKE_REPORT.text)
    .map((r) => r.text);

describe('the stage of the check (#468, decision 3)', () => {
  it('keeps the start over a change of the stage and ends with „Aus“', async () => {
    const s = await world();
    await stageTo(s, 1);
    const since = s.ctx.clock.t;
    s.ctx.clock.t += 5000;
    for (const stage of [2, 3, 1])
      expect((await stageTo(s, stage)).json).toMatchObject({
        botCheck: { since, stage },
      });
    expect(s.ctx.admin.botCheck('u_Lea')).toEqual({ since, stage: 1 });
    await stageTo(s, 0);
    expect(s.ctx.admin.botCheck('u_Lea')).toBeNull();
    // Switching a brake on from „Aus“ starts the period there.
    s.ctx.clock.t += 5000;
    await stageTo(s, 3);
    expect(s.ctx.admin.botCheck('u_Lea')).toEqual({
      since: s.ctx.clock.t,
      stage: 3,
    });
  });
});

describe('the report of a brake (#468, comment 4; coordinator, 2026-11-28)', () => {
  it('is sent only while „Nachricht bei Bremse“ is on', async () => {
    const s = await world();
    await stageTo(s, 2);
    expect(reports(s)).toEqual([]);
  });

  it('is sent when a brake is switched on from no brake, not between the brakes and not when it ends', async () => {
    const s = await world();
    told(s, true);
    s.ctx.db
      .prepare("INSERT INTO push_subscriptions VALUES ('e', 'u_Lea', 'k', 'a')")
      .run();
    await stageTo(s, 1);
    expect(reports(s)).toEqual([]);
    await stageTo(s, 2);
    expect(reports(s)).toEqual([BRAKE_REPORT.text]);
    await stageTo(s, 3);
    await stageTo(s, 2);
    await stageTo(s, 1);
    expect(reports(s)).toHaveLength(1);
    await stageTo(s, 3);
    await stageTo(s, 0);
    await stageTo(s, 2);
    expect(reports(s)).toHaveLength(3);
    const report = s.ctx.reports.ofPlayer('u_Lea')[0]!;
    expect(report).toMatchObject({ type: 'info', ...BRAKE_REPORT });
    // Each report goes as a push of the kind „Servernachrichten“.
    expect(
      s.ctx.db
        .prepare(
          "SELECT kind, body, topic FROM push_jobs WHERE topic = 'announcement' AND body = ?",
        )
        .all(BRAKE_REPORT.text),
    ).toEqual(
      Array.from({ length: 3 }, () => ({
        kind: 'messages',
        body: BRAKE_REPORT.text,
        topic: 'announcement',
      })),
    );
  });
});

describe('the brake of the game actions (#468, decisions 5 and 6)', () => {
  async function braked(stage: number, message = false) {
    const s = await world();
    if (message) told(s, true);
    await stageTo(s, stage);
    const p = await start({ ctx: s.ctx });
    await p.call('POST', '/api/login', { name: 'lea', password: 'secret1' });
    const act = () =>
      p.call('POST', '/api/action', { type: 'rename', name: 'Heim' });
    const auto = () => p.call('POST', '/api/action', { type: 'read' });
    return { s, p, act, auto };
  }

  it('lets „Prüfen“ alone pass at the pace of everyone', async () => {
    const { act } = await braked(1);
    for (let i = 0; i < 20; i++) expect((await act()).status).toBe(200);
  });

  it('refuses within the minimum gap of the light brake, with the general text while the message is off', async () => {
    const { s, act } = await braked(2);
    expect((await act()).status).toBe(200);
    s.ctx.clock.t += 999;
    expect((await act()).json).toEqual({ error: TEXT });
    // The gap counts from the last action taken, not from a refused one.
    s.ctx.clock.t += 1;
    expect((await act()).status).toBe(200);
  });

  it('names the brake in the refusal while the message is on', async () => {
    const { s, act } = await braked(3, true);
    expect((await act()).status).toBe(200);
    s.ctx.clock.t += 4999;
    expect((await act()).json).toEqual({ error: BRAKE_REFUSAL });
    s.ctx.clock.t += 1;
    expect((await act()).status).toBe(200);
  });

  it('takes at most the actions per minute of the brake, refused ones counted', async () => {
    const { s, act } = await braked(2);
    s.ctx.admin.putSettings([['botLightGap', 0]]);
    for (let i = 0; i < 30; i++) expect((await act()).status).toBe(200);
    expect((await act()).json).toEqual({ error: TEXT });
    s.ctx.clock.t += 60000;
    expect((await act()).status).toBe(200);
  });

  it('never brakes an action of the admin, even for a braked admin (review of #501)', async () => {
    const s = await world();
    s.ctx.admin.setBotCheck('u_Boss', { since: s.ctx.clock.t, stage: 3 });
    const save = () =>
      s.call('POST', '/api/action', {
        type: 'botSettings',
        settings: {
          botLightPerMinute: '30',
          botLightGap: '1',
          botStrongPerMinute: '10',
          botStrongGap: '5',
          botBrakeMessage: '0',
          accountDetect: '0',
        },
      });
    for (let i = 0; i < 3; i++)
      expect((await save()).json?.msg).toBe('Automatisierung gespeichert.');
    // A play action of the same admin is braked.
    const rename = () =>
      s.call('POST', '/api/action', { type: 'rename', name: 'Heim' });
    // (The admin of the test has no planet to rename: the first passes the
    // brake and is refused by the game; the second within 5 s by the brake.)
    expect((await rename()).json?.error).not.toBe(TEXT);
    expect((await rename()).json).toEqual({ error: TEXT });
  });

  it('does not brake what the page sends by itself', async () => {
    const { act, auto } = await braked(3);
    expect((await act()).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await auto()).status).toBe(200);
  });

  it('does not brake the play time reports', async () => {
    const { s, p } = await braked(3);
    for (let seq = 0; seq < 5; seq++) {
      const r = await p.call('POST', '/api/playtime', {
        instance: 'page-0001',
        seq,
        state: 'active',
        since: null,
      });
      expect(r.json?.error).toBeUndefined();
      s.ctx.clock.t += 100;
    }
  });

  it('notes a refusal in the audit log at most once an hour, apart from the hits of the limit', async () => {
    const { s, act } = await braked(3);
    const brakes = () =>
      s.ctx.db
        .prepare(
          "SELECT actor, category, action, outcome, detail FROM audit_events WHERE action = 'brake'",
        )
        .all();
    await act();
    await act();
    await act();
    expect(brakes()).toEqual([
      {
        actor: 'u_Lea',
        category: 'game',
        action: 'brake',
        outcome: 'rejected',
        detail: JSON.stringify({ limit: 10, gapSeconds: 5 }),
      },
    ]);
    s.ctx.clock.t += HOUR - 1;
    await act();
    expect(brakes()).toHaveLength(1);
    s.ctx.clock.t += 1;
    await act();
    await act();
    expect(brakes()).toHaveLength(2);
    // The hints of the record count no refusal of the brake.
    const since = s.ctx.admin.botCheck('u_Lea')!.since;
    const days = botHints(
      s.ctx.admin.gameActions('u_Lea', since),
      [],
      since,
      s.ctx.clock.t,
    );
    expect(days.reduce((n, d) => n + d.limitHits, 0)).toBe(0);
    // Only the renames taken are actions; the refusals are not.
    expect(days.reduce((n, d) => n + d.actions, 0)).toBe(
      s.ctx.admin
        .gameActions('u_Lea', since)
        .filter((a) => a.action !== 'brake').length,
    );
    expect(days.reduce((n, d) => n + d.actions, 0)).toBeGreaterThan(0);
    expect(
      s.ctx.admin.gameActions('u_Lea', since).map((a) => a.action),
    ).toContain('brake');
  });
});

describe('the settings of the tab „Automatisierung“ (#468, B1)', () => {
  const values = {
    botLightPerMinute: '40',
    botLightGap: '2',
    botStrongPerMinute: '5',
    botStrongGap: '10',
    botBrakeMessage: '1',
    accountDetect: '1',
  };

  it('start at the proposed values and reach only the admin', async () => {
    const s = await world();
    expect(shown(s.ctx, 'u_Lea')).toBeNull();
    expect(shown(s.ctx, 'u_Boss')!.values).toEqual({
      botLightPerMinute: 30,
      botLightGap: 1,
      botStrongPerMinute: 10,
      botStrongGap: 5,
      botBrakeMessage: 0,
      accountDetect: 0,
    });
  });

  it('are saved by the admin with the values before and after in the audit log', async () => {
    const s = await world();
    const saved = await s.call('POST', '/api/action', {
      type: 'botSettings',
      settings: values,
    });
    expect(saved.json?.msg).toBe('Automatisierung gespeichert.');
    const audit = s.ctx.db
      .prepare(
        "SELECT actor, category, outcome, detail FROM audit_events WHERE action = 'botSettings'",
      )
      .all() as { detail: string }[];
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor: 'u_Boss',
      category: 'admin.write',
      outcome: 'ok',
    });
    expect(JSON.parse(audit[0]!.detail)).toEqual({
      before: {
        botLightPerMinute: 30,
        botLightGap: 1,
        botStrongPerMinute: 10,
        botStrongGap: 5,
        botBrakeMessage: 0,
        accountDetect: 0,
      },
      after: {
        botLightPerMinute: 40,
        botLightGap: 2,
        botStrongPerMinute: 5,
        botStrongGap: 10,
        botBrakeMessage: 1,
        accountDetect: 1,
      },
    });
    expect(shown(s.ctx, 'u_Boss')!.values).toEqual({
      botLightPerMinute: 40,
      botLightGap: 2,
      botStrongPerMinute: 5,
      botStrongGap: 10,
      botBrakeMessage: 1,
      accountDetect: 1,
    });
  });

  it('refuse every value out of its range and save nothing, and refuse a player', async () => {
    const s = await world();
    expect(() =>
      runAction(s.ctx, 'u_Boss', {
        type: 'botSettings',
        settings: { ...values, botLightPerMinute: '120', botBrakeMessage: '2' },
      }),
    ).toThrow(
      'Leichte Bremse: Aktionen je Minute: ganze Zahl von 1 bis 119. Nachricht bei Bremse: ganze Zahl von 0 bis 1.',
    );
    expect(s.ctx.admin.setting('botLightPerMinute')).toBeUndefined();
    expect(() =>
      runAction(s.ctx, 'u_Lea', { type: 'botSettings', settings: values }),
    ).toThrow('Nur der Admin darf das.');
  });

  it('refuse a cleared field and keep the stored value (review of #501)', async () => {
    const s = await world();
    runAction(s.ctx, 'u_Boss', { type: 'botSettings', settings: values });
    for (const [key, label] of [
      [
        'botStrongGap',
        'Starke Bremse: Mindestabstand (s): ganze Zahl von 0 bis 60.',
      ],
      ['botBrakeMessage', 'Nachricht bei Bremse: ganze Zahl von 0 bis 1.'],
    ] as const) {
      const r = await s.call('POST', '/api/action', {
        type: 'botSettings',
        settings: { ...values, [key]: '' },
      });
      expect(r.json).toEqual({ error: label });
    }
    expect(s.ctx.admin.setting('botStrongGap')).toBe(10);
    expect(s.ctx.admin.setting('botBrakeMessage')).toBe(1);
  });

  it('hold over a new round', async () => {
    const s = await world();
    runAction(s.ctx, 'u_Boss', { type: 'botSettings', settings: values });
    runAction(s.ctx, 'u_Boss', { type: 'reset' });
    expect(s.ctx.admin.setting('botStrongGap')).toBe(10);
    expect(s.ctx.admin.setting('botBrakeMessage')).toBe(1);
    expect(s.ctx.admin.setting('accountDetect')).toBe(1);
  });
});
