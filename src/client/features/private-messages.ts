// The browser side of the private messages (#226): the components of
// „Nachrichten“ own their forms and ask for an action through the event
// `pm:act` (logic/private-messages.ts); this feature sends it, asks the
// question before a deletion or a report, and answers whether it went
// through, so a form empties only then. The server checks every action.
import {
  isLoad,
  PM_EVENT,
  questionFor,
  type PmCall,
  type PmLoad,
  type PmRequest,
} from '../logic/private-messages.ts';
import type { ClientCtx, ClientFeature } from './contract.ts';

type Act = ClientCtx['act'];

/** Sends the action a component chose; the name of the call picks the type of its data. */
function send(act: Act, call: Exclude<PmCall, PmLoad>): Promise<boolean> {
  switch (call[0]) {
    case 'sendPrivateMessage':
      return act(call[0], call[1]);
    case 'readPrivateMessages':
      return act(call[0], call[1]);
    case 'deletePrivateMessage':
      return act(call[0], call[1]);
    case 'deletePrivateConversation':
      return act(call[0], call[1]);
    case 'reportPrivateMessage':
      return act(call[0], call[1]);
    case 'blockPlayer':
      return act(call[0], call[1]);
    case 'unblockPlayer':
      return act(call[0], call[1]);
    case 'privateMessageOptions':
      return act(call[0], call[1]);
  }
}

/** The way a request is sent: a refusal as a note, quietly, or to the component itself (#349). */
function actOf(ctx: ClientCtx, request: PmRequest): Act {
  const refused = request.refused;
  if (refused) return (type, ...data) => ctx.actOwn(refused, type, ...data);
  return request.quiet ? ctx.quiet : ctx.act;
}

/** Runs one request: ask first where an action cannot be taken back, then send. */
export async function answer(
  ctx: ClientCtx,
  request: PmRequest,
  confirm: (question: string) => boolean,
): Promise<void> {
  const question = questionFor(request.call);
  if (question !== null && !confirm(question)) return request.done(false);
  const call = request.call;
  // A load reads and changes nothing: the answer's data, no new state. The
  // components ask for one only from a click (a button, opening a conversation
  // or the tab), never from a redraw (Q32, Q33).
  if (isLoad(call)) {
    try {
      const answer = await ctx.api('/api/action', {
        type: call[0],
        ...call[1],
      });
      request.done(true, (answer.data ?? {}) as Record<string, unknown>);
    } catch (error) {
      ctx.toast((error as Error).message, error as Error);
      request.done(false);
    }
    return;
  }
  request.done(await send(actOf(ctx, request), call));
}

export const clientFeature = {
  listen: (ctx) => {
    document.addEventListener(PM_EVENT, (event) => {
      void answer(ctx, (event as CustomEvent<PmRequest>).detail, (q) =>
        window.confirm(q),
      );
    });
  },
  acts: () => ({}),
} satisfies ClientFeature;
