// #597 (review): a feature that is switched off has no side effect, also not
// one that another feature's action starts. Before #597, switching guilds off
// meant a new round that deleted the guilds; now they survive a live
// switch-off, so the events and pushes that the fleet and account actions
// write for a guild must stop with the switch.
import { describe, expect, it } from 'vitest';
import type { Fleet } from '../../core/types.ts';
import {
  addPlanet,
  addUser,
  queuedPushes,
  subscribePush,
  testCtx,
} from '../test-helpers.ts';
import { deleteAccount } from '../delete-account.ts';
import { runAction } from './dispatch.ts';
import { stateFor } from './state.ts';
import { attackEvent, memberEvent, notify, rankEvent } from './guild-events.ts';

function world() {
  const ctx = testCtx();
  for (const n of ['Lea', 'Bo', 'Vex']) addUser(ctx, n);
  addPlanet(ctx, 'u_Lea', { g: 1, s: 1, p: 5 });
  addPlanet(ctx, 'u_Vex', { g: 1, s: 9, p: 9 });
  runAction(ctx, 'u_Lea', {
    type: 'createGuild',
    tag: 'OR',
    name: 'Outer Rim',
  });
  const id = ctx.guilds.membership('u_Lea')!.guild_id;
  runAction(ctx, 'u_Bo', { type: 'applyToGuild', id });
  runAction(ctx, 'u_Lea', {
    type: 'reviewGuildApplication',
    uid: 'u_Bo',
    accept: true,
  });
  subscribePush(ctx, 'u_Lea');
  subscribePush(ctx, 'u_Bo');
  // The pushes and the chat of the set-up are no part of the case.
  ctx.db.exec('DELETE FROM push_jobs; DELETE FROM guild_chat');
  return { ctx, id };
}

const attack: Fleet = {
  id: 'f1',
  owner: 'u_Vex',
  from: 'p1_9_9',
  fromC: { g: 1, s: 9, p: 9 },
  to: 'p1_1_5',
  toC: { g: 1, s: 1, p: 5 },
  mission: 'attack',
  ships: { lf: 5 },
  cargo: { m: 0, c: 0, d: 0 },
  dep: 0,
  arr: 9e12,
  ret: 9e12,
  state: 'out',
  recalled: false,
  fuel: 0,
};

const chatRows = (ctx: ReturnType<typeof world>['ctx']): number =>
  ctx.db.prepare('SELECT COUNT(*) FROM guild_chat').pluck().get() as number;

describe('a switched-off guild feature has no side effect of another feature (#597)', () => {
  it('writes the attack event and pushes it while guilds are on (the case is real)', () => {
    const { ctx } = world();
    attackEvent(ctx, attack, 'u_Lea');
    expect(chatRows(ctx)).toBe(1);
    expect(queuedPushes(ctx).map((p) => [p.user, p.kind])).toEqual([
      ['u_Bo', 'guilds'],
    ]);
  });

  it('writes no attack event and queues no guild push while guilds are off', () => {
    const { ctx } = world();
    ctx.admin.putSettings([['roundGuilds', 0]]);
    attackEvent(ctx, attack, 'u_Lea');
    attackEvent(ctx, attack, 'u_Bo');
    expect(chatRows(ctx)).toBe(0);
    expect(queuedPushes(ctx)).toEqual([]);
  });

  it('stops every writer of the event module, not the attack alone', () => {
    const { ctx, id } = world();
    ctx.admin.putSettings([['roundGuilds', 0]]);
    memberEvent(ctx, id, 'leave', 'u_Bo');
    memberEvent(ctx, id, 'remove', 'u_Bo', 'u_Lea');
    rankEvent(ctx, id, 'u_Bo', 'Offizier', 'u_Lea');
    notify(ctx, ctx.guilds.get(id)!, 'guild-chat', 1, []);
    notify(ctx, ctx.guilds.get(id)!, 'guild-events', 1, []);
    expect(chatRows(ctx)).toBe(0);
    expect(queuedPushes(ctx)).toEqual([]);
  });

  it('writes events again once guilds are switched on again', () => {
    const { ctx } = world();
    ctx.admin.putSettings([['roundGuilds', 0]]);
    attackEvent(ctx, attack, 'u_Lea');
    ctx.admin.putSettings([['roundGuilds', 1]]);
    attackEvent(ctx, attack, 'u_Lea');
    expect(chatRows(ctx)).toBe(1);
  });
});

describe('the account of the leader of a guild, with guilds off (#597)', () => {
  it('dissolves the guild with the account, as with guilds on: the warning must show', () => {
    const { ctx, id } = world();
    ctx.admin.putSettings([['roundGuilds', 0]]);
    deleteAccount(ctx, ctx.players.get('u_Lea')!, 'secret1');
    expect(ctx.guilds.get(id)).toBeUndefined();
    expect(ctx.guilds.membership('u_Bo')).toBeUndefined();
  });
});

describe('the state tells who leads a guild, also on the lock screen of the vacation (#597)', () => {
  const leads = (ctx: ReturnType<typeof world>['ctx'], uid: string): unknown =>
    (stateFor(ctx, ctx.players.get(uid)!) as { me: { leadsGuild?: boolean } })
      .me.leadsGuild;

  it('is true for the founder, false for a member and for a player outside', () => {
    const { ctx } = world();
    expect([
      leads(ctx, 'u_Lea'),
      leads(ctx, 'u_Bo'),
      leads(ctx, 'u_Vex'),
    ]).toEqual([true, false, false]);
  });

  it('is sent in the vacation mode and with guilds off, as the account of a founder dissolves its guild then too', () => {
    const { ctx } = world();
    ctx.admin.putSettings([['roundGuilds', 0]]);
    for (const uid of ['u_Lea', 'u_Bo']) {
      const u = ctx.players.get(uid)!;
      ctx.players.save({ ...u, vacation: ctx.now() });
    }
    expect(leads(ctx, 'u_Lea')).toBe(true);
    expect(leads(ctx, 'u_Bo')).toBe(false);
  });
});
