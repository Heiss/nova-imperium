// The column types narrower than SQLite's (#583, owner, 2026-12-01): a
// flag as 0 or 1, a text as the values its CHECK allows [V]. Plain data,
// read by scripts/gen-features.ts for src/server/db/schema.gen.ts.
import type { ColumnTypes } from './contract.ts';

export const columnTypes = {
  message_options: {
    friends_only: '0 | 1',
  },
  private_messages: {
    read: '0 | 1',
    hidden_sender: '0 | 1',
    hidden_recipient: '0 | 1',
  },
} as const satisfies ColumnTypes;
