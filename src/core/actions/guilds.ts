// The input of the actions of the guilds (#317); see ../actions.ts.
import { type Attr, input, type None } from '../action-input.ts';

/** The tag, the name and the description of a guild. */
interface GuildProfile {
  tag: string;
  name: string;
  description: string;
}

export const actionInputs = {
  createGuild: input<GuildProfile>({
    kind: 'change',
    journal: { tag: 'length', name: 'length', description: 'length' },
  }),
  updateGuild: input<GuildProfile>({
    kind: 'change',
    journal: { tag: 'length', name: 'length', description: 'length' },
  }),
  applyToGuild: input<{ id: Attr }>({
    kind: 'change',
    journal: { id: 'keep' },
  }),
  reviewGuildApplication: input<{ uid: Attr; accept: boolean }>({
    kind: 'change',
    journal: { uid: 'seat', accept: 'keep' },
  }),
  leaveGuild: input<None>({ kind: 'change', journal: {} }),
  manageGuildMember: input<{ uid: Attr; transfer: boolean; rank?: string }>({
    kind: 'change',
    journal: { uid: 'seat', transfer: 'keep', rank: 'keep' },
  }),
};
