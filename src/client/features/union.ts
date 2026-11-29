// The browser side of the attack union („Verbandsangriff“, #225, #466):
// planning a union with an own Sturmangriff (the choice „Neuen Verband
// planen“ of the row „Verband“ and its arrival), inviting a player by name,
// and joining: „Beitreten“ and the choice „Verband“ of the fleet form fill
// the form with the target and the mission of the union; „Abbrechen“ of a
// planned start of the leader's fleet (#478). The fleet form
// itself sends the plan and the join (the fields `plan` and `union` of
// „send“, features/fleet.ts); the markup is in
// views/union.ts, what it shows in logic/union.ts. The position of the
// target, the kind, the mission, the union chosen and the names to invite are
// the state of the fleet form (logic/fleet-form.svelte.ts, #332).
import { setField } from '../dom.ts';
import { focusUnionPlanning } from '../logic/union-planning.ts';
import { unionEditor } from '../logic/union-editor.svelte.ts';
import { flushSync } from 'svelte';
import { fleetForm } from '../logic/fleet-form.svelte.ts';
import { joinChoices, PLAN } from '../logic/union.ts';
import { client } from '../logic/state.svelte.ts';
import type { ClientCtx, ClientFeature, Data } from './contract.ts';

/**
 * Fills the fleet form for the union `id` (or clears the choice): the target
 * and a Sturmangriff, and calculates the preview again.
 */
function pick(id: string): void {
  // Planning keeps the target typed and makes the mission a Sturmangriff.
  if (id === PLAN) {
    client.ui.union = null;
    fleetForm.union = PLAN;
    fleetForm.mission = 'attack';
    return;
  }
  const choice = client.view
    ? joinChoices(client.view).find((c) => c.id === id)
    : undefined;
  client.ui.union = choice?.id ?? null;
  fleetForm.union = choice?.id ?? '';
  if (!choice) return;
  const kind = choice.moon ? 'moon' : 'planet';
  client.ui.ft = { ...choice.to, kind };
  client.ui.fm = 'attack';
  client.ui.fk = kind;
  const { g, s, p } = choice.to;
  fleetForm.to = { g: String(g), s: String(s), p: String(p) };
  fleetForm.kind = kind;
  fleetForm.mission = 'attack';
  // The position is in the field before the input event reads it.
  flushSync();
  document
    .getElementById('t_g')
    ?.dispatchEvent(new Event('input', { bubbles: true }));
}

async function inviteFromPlan(ctx: ClientCtx, { id }: Data): Promise<void> {
  const input = document.getElementById(
    'union-invite-' + id,
  ) as HTMLInputElement | null;
  const name = input?.value.trim();
  if (id && input && name && (await ctx.act('inviteUnion', { id, name }))) {
    setField(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

async function saveContribution(
  ctx: ClientCtx,
  { id, contribution }: Data,
): Promise<void> {
  if (!id) return;
  const editor = document.getElementById('union-contribution-' + id);
  const from =
    editor?.querySelector<HTMLInputElement>('input[name="from"]')?.value;
  if (!editor || !from) return;
  const ships = Object.fromEntries(
    [...editor.querySelectorAll<HTMLInputElement>('[data-union-ship]')].map(
      (i) => [i.dataset.unionShip!, i.valueAsNumber || 0],
    ),
  );
  if (await ctx.act('saveUnionContribution', { id, from, ships, contribution }))
    unionEditor.plan = '';
}

/** The data-act handlers of the attack union; the choice in the fleet form is listened to here. */
export const clientFeature = {
  listen: () => {
    document.addEventListener('change', (e) => {
      const field = e.target as HTMLSelectElement;
      if (field.id === 't_u') pick(field.value);
    });
  },
  acts: (ctx) => ({
    inviteUnion: async (d) => {
      const id = d.id ?? '';
      const name = (fleetForm.invite[id] ?? '').trim();
      if (name && (await ctx.act('inviteUnion', { id, name })))
        fleetForm.invite[id] = '';
    },
    showUnionPlanning: (d) => {
      if (!d.id) return;
      if (!client.game?.unionPlanning?.plans.some((plan) => plan.id === d.id)) {
        ctx.toast('Diese Verbandsplanung ist nicht mehr verfügbar.', true);
        return;
      }
      ctx.go('fleet');
      focusUnionPlanning(d.id);
    },
    inviteUnionDraft: (d) => inviteFromPlan(ctx, d),
    saveUnionContribution: (d) => saveContribution(ctx, d),
    removeUnionContribution: (d) => {
      if (d.id && d.contribution)
        return ctx.act('removeUnionContribution', {
          id: d.id,
          contribution: d.contribution,
        });
    },
    setUnionArrival: (d) => {
      if (d.id && d.arrival)
        return ctx.act('setUnionArrival', {
          id: d.id,
          arrival: Number(d.arrival),
        });
    },
    startUnionDraft: (d) => {
      if (d.id)
        return ctx.act('startUnionDraft', {
          id: d.id,
          ...(d.arrival && { arrival: Number(d.arrival) }),
        });
    },
    cancelUnionDraft: (d) => {
      if (d.id) return ctx.act('cancelUnionDraft', { id: d.id });
    },
    joinUnion: (d) => pick(d.id ?? ''),
    // The leader aborts his planned start: the union is dissolved (#478).
    cancelPlan: (d) => ctx.act('cancelPlan', { id: d.id ?? '' }),
  }),
} satisfies ClientFeature;
