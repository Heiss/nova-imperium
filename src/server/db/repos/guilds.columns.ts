// The column types narrower than SQLite's (#583, owner, 2026-12-01): a
// flag as 0 or 1, a text as the values its CHECK allows [V]. Plain data,
// read by scripts/gen-features.ts for src/server/db/schema.gen.ts.
import type { ColumnTypes } from './contract.ts';

export const columnTypes = {
  guild_chat: {
    kind: "'message' | 'join' | 'leave' | 'remove' | 'rank' | 'attack'",
  },
  guild_members: {
    status: "'pending' | 'member'",
  },
  guild_rank_rights: {
    right_key:
      "'applications' | 'remove' | 'assign' | 'profile' | 'ranks' | 'chat-read' | 'chat-write' | 'chat-delete'",
  },
} as const satisfies ColumnTypes;
