// The input of the actions of the core game: queues, shares, name, display options, reports (#317); see ../actions.ts.
import { type Attr, input, type None } from '../action-input.ts';

export const actionInputs = {
  build: input<{
    key: Attr;
    /** An alias of the planet the envelope carries; the browser does not send it. */
    at?: string;
  }>({ kind: 'change', journal: { planet: 'keep', at: 'keep', key: 'keep' } }),
  cancelBuild: input<None>({ kind: 'change', journal: { planet: 'keep' } }),
  research: input<{ key: Attr }>({
    kind: 'change',
    journal: { planet: 'keep', key: 'keep' },
  }),
  cancelResearch: input<None>({ kind: 'change', journal: {} }),
  order: input<{ key: Attr; n: number }>({
    kind: 'change',
    journal: { planet: 'keep', key: 'keep', n: 'keep' },
  }),
  cancelOrder: input<{ pos: number; key: Attr }>({
    kind: 'change',
    journal: { planet: 'keep', key: 'keep', pos: 'keep' },
  }),
  pct: input<{ key: Attr; v: string | number }>({
    kind: 'change',
    journal: { planet: 'keep', key: 'keep', v: 'keep' },
  }),
  rename: input<{ name: string }>({
    kind: 'change',
    journal: { planet: 'keep', name: 'length' },
  }),
  options: input<{ probes: number; explain?: string; levelTable?: string }>({
    kind: 'change',
    journal: { explain: 'keep', levelTable: 'keep', probes: 'keep' },
  }),
  read: input<None>({ kind: 'auto', journal: {} }),
  delrep: input<{ id: Attr }>({ kind: 'change', journal: { id: 'keep' } }),
  delall: input<None>({ kind: 'change', journal: {} }),
};
