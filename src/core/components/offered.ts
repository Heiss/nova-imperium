// The component `offered` (#375, owner, 2026-11-22: foundation of v3): the
// one rule of whether the round offers a catalog entry. An entry without it
// is always offered. A switched-off feature (the Handelsposten with the
// marketplace, the Kolonialverwaltung with the colony research) declares its
// rule in its own entry; the lists, the checks of build and research, the
// hints and the Lexicanum all ask `entryOffered` (src/core/catalog.ts) and
// name no key.
//
// What a player already has of an entry that is not offered stays stored and
// visible in their own views, but has no effect and cannot be extended or
// built; switched on again, it is all there (owner, 2026-11-30, #375).
import type { Universe } from '../types.ts';

/** Whether the round of the universe offers the entry. */
export type Offered = (universe: Universe) => boolean;
