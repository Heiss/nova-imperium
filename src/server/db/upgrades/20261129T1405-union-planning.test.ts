import { describe, expect, it } from 'vitest';
import { databaseAt, migrationsThrough } from '../../../test/migrations.ts';
import { migrate } from '../database.ts';
import migrations from '../migrations/466/migrations.ts';
import { Store } from '../store.ts';

const ID = '20261129T1405-union-planning';

describe(`upgrade to migration ${ID}`, () => {
  it('keeps the existing union and makes the new planning store available', () => {
    expect(migrations.map((m) => m.id)).toContain(ID);
    const through = migrationsThrough(ID);
    const db = databaseAt(through.length - 1);
    db.exec(`
      INSERT INTO users (id, name, salt, pw_hash, created)
        VALUES ('leader', 'Orion', 's', 'h', 1);
      INSERT INTO attack_unions (id, leader, lead, target, to_g, to_s, to_p, arr)
        VALUES ('legacy', 'leader', 'legacy', 'p1_3_7', 1, 3, 7, 5000);
    `);
    expect(migrate(db, through)).toBe(1);
    const unions = new Store(db).repos.unions;
    expect(unions.get('legacy')).toMatchObject({ leader: 'leader', arr: 5000 });
    expect(unions.drafts()).toEqual([]);
    const draft = {
      id: 'plan',
      leader: 'leader',
      to: 'p1_3_7',
      targetOwner: 'defender',
      destination: { g: 1, s: 3, p: 7 },
      expires: 90_000,
      invited: [],
      contributions: [],
    };
    unions.saveDraft(draft);
    expect(unions.draft('plan')).toEqual(draft);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });
});
