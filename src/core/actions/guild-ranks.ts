// The input of the actions of the ranks of a guild and its dissolving (#317); see ../actions.ts.
import { type Attr, input } from '../action-input.ts';

export const actionInputs = {
  createGuildRank: input<{ name: string }>({
    kind: 'change',
    journal: { name: 'length' },
  }),
  renameGuildRank: input<{ rank: Attr; name: string }>({
    kind: 'change',
    journal: { rank: 'keep', name: 'length' },
  }),
  setGuildRankRights: input<{ rank: Attr; rights: string[] }>({
    kind: 'change',
    journal: { rank: 'keep', rights: 'keep' },
  }),
  moveGuildRank: input<{ rank: Attr; up: boolean }>({
    kind: 'change',
    journal: { rank: 'keep', up: 'keep' },
  }),
  deleteGuildRank: input<{ rank: Attr }>({
    kind: 'change',
    journal: { rank: 'keep' },
  }),
  setGuildDefaultRank: input<{ rank: Attr }>({
    kind: 'change',
    journal: { rank: 'keep' },
  }),
  assignGuildRank: input<{ uid: Attr; rank: string }>({
    kind: 'change',
    journal: { uid: 'seat', rank: 'keep' },
  }),
  dissolveGuild: input<{ tag: string }>({
    kind: 'change',
    journal: { tag: 'length' },
  }),
};
