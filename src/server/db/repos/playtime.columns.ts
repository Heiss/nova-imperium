// The column types narrower than SQLite's (#583, owner, 2026-12-01): a
// flag as 0 or 1, a text as the values its CHECK allows [V]. Plain data,
// read by scripts/gen-features.ts for src/server/db/schema.gen.ts.
import type { ColumnTypes } from './contract.ts';

export const columnTypes = {
  playtime_events: {
    state: "'active' | 'inactive' | 'background'",
    reason: "'start' | 'heartbeat' | 'idle' | 'background'",
  },
} as const satisfies ColumnTypes;
