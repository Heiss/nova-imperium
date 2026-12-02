// `moveHome` of the E2E seed (e2e/seed/relocate.ts, #643): the home planet
// moves to another position and stays the same planet. A planet's id is its
// position, so the seed writes a new row and deletes the old one; whatever the
// row holds beyond the fields of Planet has to be taken along, or the activity
// the registration login recorded is gone and a test that expects „Aktiv“ after
// `register()` depends on a click ping that can lose a race with the logout.
import { describe, expect, it } from 'vitest';
import { part } from '../../e2e/seed/relocate.ts';
import type { Seed } from '../../e2e/seed/lib/types.ts';
import { addPlanet, addUser, testCtx } from '../server/test-helpers.ts';

const AT = 1_700_000_123_456;

/** A player with the one home planet [1:2:3], active at `AT` unless `active` is null, and the seed call that moves it. */
function setup(active: number | null = AT, moveHome = { g: 2, s: 7, p: 9 }) {
  const ctx = testCtx();
  const user = addUser(ctx, 'Anna');
  const home = addPlanet(ctx, user.id, {
    g: 1,
    s: 2,
    p: 3,
    name: 'Heimat',
    res: { m: 11, c: 22, d: 33 },
    b: { metal: 4 },
    ships: { lc: 5 },
  });
  if (active !== null) ctx.planets.markActive([home.id], active);
  const { store } = ctx;
  const found = store.planetOfUser(user.id)!;
  const seed: Seed = {
    store,
    d: { name: 'Anna', moveHome },
    user: store.userByName('Anna')!,
    planet: found,
    home: { ...found },
  };
  return {
    ctx,
    seed,
    oldId: home.id,
    newId: `p${moveHome.g}_${moveHome.s}_${moveHome.p}`,
  };
}

/** Every column of a planet's row by name. */
const row = (ctx: ReturnType<typeof testCtx>, id: string) =>
  ctx.db.prepare('SELECT * FROM planets WHERE id = ?').get(id) as
    Record<string, unknown> | undefined;

describe('moveHome of the E2E seed (#643)', () => {
  it('moves the planet: the new id and position, the old row gone, the owner and all it holds the same', () => {
    const { ctx, seed, oldId, newId } = setup();
    part.apply(seed);
    expect(ctx.planets.get(oldId)).toBeNull();
    expect(ctx.planets.get(newId)).toMatchObject({
      id: newId,
      g: 2,
      s: 7,
      p: 9,
      name: 'Heimat',
      res: { m: 11, c: 22, d: 33 },
      b: { metal: 4 },
      ships: { lc: 5 },
      owner: seed.user.id,
    });
    expect(ctx.planets.ofOwner(seed.user.id)).toHaveLength(1);
    expect(seed.planet.id).toBe(newId);
    expect(seed.home.id).toBe(newId);
  });

  it('keeps the activity the planet had: the login of the registration (#643)', () => {
    const { ctx, seed, newId } = setup();
    part.apply(seed);
    expect(ctx.planets.activeAt(newId)).toBe(AT);
    expect(ctx.planets.activeTimes()).toEqual({ [newId]: AT });
  });

  it('adds no activity to a planet that had none', () => {
    const { ctx, seed, newId } = setup(null);
    part.apply(seed);
    expect(ctx.planets.activeAt(newId)).toBeNull();
  });

  it('keeps every column of the row but the position: a new column must be taken along too', () => {
    const { ctx, seed, oldId, newId } = setup();
    const before = row(ctx, oldId)!;
    // The columns of the table as they are today. A new one: does the move keep it? Add it here, and to relocate.ts if not.
    expect(Object.keys(before).sort()).toEqual(
      [
        'active_at',
        'bq_back_c',
        'bq_back_d',
        'bq_back_m',
        'bq_cost_c',
        'bq_cost_d',
        'bq_cost_m',
        'bq_end',
        'bq_key',
        'bq_lvl',
        'bq_start',
        'created',
        'diameter',
        'g',
        'id',
        'kind',
        'name',
        'owner',
        'p',
        'res_c',
        'res_d',
        'res_m',
        's',
        'sq_t',
        't',
        'temp',
        'unlimited',
      ].sort(),
    );
    part.apply(seed);
    const kept = Object.fromEntries(
      Object.entries(before).filter(
        ([c]) => !['id', 'g', 's', 'p'].includes(c),
      ),
    );
    expect(row(ctx, newId)).toMatchObject(kept);
  });

  it('refuses a player with more than one planet and a position that is taken', () => {
    const many = setup();
    addPlanet(many.ctx, many.seed.user.id, { g: 1, s: 2, p: 4 });
    expect(() => part.apply(many.seed)).toThrow('has one planet only');
    const taken = setup();
    addPlanet(taken.ctx, addUser(taken.ctx, 'Bert').id, { g: 2, s: 7, p: 9 });
    expect(() => part.apply(taken.seed)).toThrow('is taken by another planet');
  });

  it('does nothing without moveHome', () => {
    const { ctx, seed, oldId } = setup();
    part.apply({ ...seed, d: { name: 'Anna' } });
    expect(ctx.planets.get(oldId)).not.toBeNull();
  });
});
