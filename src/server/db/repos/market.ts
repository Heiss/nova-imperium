// The state of the marketplace (#171, okf/features/marketplace.md): the
// price of each pair after its last exchange and the amount each player gave
// on each UTC day, in the tables of migration 20261118T2324-marketplace.
import type { Pair, PriceState } from '../../../core/market.ts';
import type { Db } from '../database.ts';
import type { MarketPricesRow, MarketUsageRow } from '../schema.gen.ts';
import type { RepositoryModule } from './contract.ts';
import { columnMap, type ColumnMap, upsert } from './column-map.ts';
import { allRows, getRow } from './rows.ts';
import type { RoundReset } from '../round-reset.ts';

export interface MarketStore {
  /** The stored price of every pair that had an exchange this round. */
  prices(): Partial<Record<Pair, PriceState>>;
  /** Stores the price of a pair and the time it was set. */
  savePrice(pair: Pair, state: PriceState): void;
  /** What the player gave on the UTC day `day`. */
  used(uid: string, day: number): number;
  /** Adds to what the player gave on `day` and forgets every earlier day. */
  addUsed(uid: string, day: number, amount: number): void;
  /** Forgets every price and every amount, for a new round. */
  clear(): void;
}

/** The table `market_prices` and the price of a pair (#171, #583). */
const PRICES: ColumnMap<'market_prices', PriceState & { pair: Pair }> =
  columnMap({
    table: 'market_prices',
    key: ['pair'],
    write: {
      pair: (p) => p.pair,
      price: (p) => p.price,
      changed: (p) => p.at,
    },
  });

/** The table `market_usage`: the amount of a player and day adds up (#171, #583). */
const USAGE: ColumnMap<
  'market_usage',
  { uid: string; day: number; amount: number }
> = columnMap({
  table: 'market_usage',
  key: ['user_id', 'day'],
  write: {
    user_id: (u) => u.uid,
    day: (u) => u.day,
    amount: (u) => u.amount,
  },
  merge: { amount: 'amount + excluded.amount' },
});

class SqliteMarket implements MarketStore {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  prices(): Partial<Record<Pair, PriceState>> {
    const rows = allRows<Pick<MarketPricesRow, 'pair' | 'price' | 'changed'>>(
      this.db.prepare('SELECT pair, price, changed FROM market_prices'),
    );
    const out: Partial<Record<Pair, PriceState>> = {};
    // The column holds one of the six pairs only (a CHECK of the table).
    for (const r of rows)
      out[r.pair] = {
        price: r.price,
        at: r.changed,
      };
    return out;
  }

  savePrice(pair: Pair, state: PriceState): void {
    upsert(this.db, PRICES, { pair, ...state });
  }

  used(uid: string, day: number): number {
    const row = getRow<Pick<MarketUsageRow, 'amount'>>(
      this.db.prepare(
        'SELECT amount FROM market_usage WHERE user_id = ? AND day = ?',
      ),
      uid,
      day,
    );
    return row?.amount ?? 0;
  }

  addUsed(uid: string, day: number, amount: number): void {
    this.db.prepare('DELETE FROM market_usage WHERE day < ?').run(day);
    upsert(this.db, USAGE, { uid, day, amount });
  }

  clear(): void {
    this.db.exec('DELETE FROM market_prices; DELETE FROM market_usage;');
  }
}

/** The prices and the daily amounts of the marketplace (#171). */
export const repository = {
  key: 'market',
  make: (db: Db): MarketStore => new SqliteMarket(db),
} as const satisfies RepositoryModule;

/** The prices and the amounts of the day start over (#171). */
export const roundReset = [
  { order: 80, clears: ['market_prices', 'market_usage'] },
] satisfies readonly RoundReset[];
