import { settle } from '../../core/settle.ts';
import type { UnionContribution } from '../../core/union-planning.ts';
import { universe, type Ctx } from './context.ts';
import { mainPlanet } from './main-planet.ts';

export function refundUnionContribution(
  ctx: Ctx,
  c: UnionContribution,
  at = ctx.now(),
): void {
  const u = ctx.players.get(c.owner);
  if (!u) return;
  const origin = ctx.planets.get(c.from);
  const stock = origin?.owner === c.owner ? origin : mainPlanet(ctx, u);
  if (!stock) return;
  const p = settle(stock, at, universe(ctx), u);
  for (const [key, count] of Object.entries(c.ships))
    p.ships[key] = (p.ships[key] ?? 0) + count;
  if (c.dep === undefined) p.res.d += c.fuel;
  ctx.planets.save(p);
}

export function releasePendingUnion(
  ctx: Ctx,
  id: string,
  at = ctx.now(),
): void {
  const draft = ctx.unions.draft(id);
  if (!draft || draft.arrival === undefined) return;
  for (const c of draft.contributions) refundUnionContribution(ctx, c, at);
  ctx.unions.deleteDraft(id);
}
