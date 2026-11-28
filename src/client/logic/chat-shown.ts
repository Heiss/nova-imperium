// Where the guild chat is in sight right now (#496): the tab „Gilde“ of
// „Nachrichten“ while it is the shown tab, and the chat window while it is open
// on „Gilde“. A member who sees the chat there has seen it, as on the page of
// its guild (#169): features/reading.ts sends the visit. The page of the guild
// is read from the view and the address, not from here. Only while the page
// is in sight (`document.visibilityState`, PR #500).
import type { ChatPlace } from './chat-place.ts';

const shown = new Set<ChatPlace>();
let seen: () => void = () => {};
/** Whether the page is in sight: a tab in the background sees nothing (PR #500). */
let visible = true;

/** `place` shows the guild chat now (`on`), or no more; a place that comes into sight is a visit. */
export function showGuildChat(place: ChatPlace, on: boolean): void {
  if (on === shown.has(place)) return;
  if (on) shown.add(place);
  else shown.delete(place);
  if (on && visible) seen();
}

/** The page came into sight (`on`) or went into the background; back in sight with the chat shown is a visit. */
export function pageInSight(on: boolean): void {
  if (on === visible) return;
  visible = on;
  if (on && shown.size > 0) seen();
}

/** Whether a place other than the page of the guild shows the chat, in a page in sight. */
export const guildChatShown = (): boolean => visible && shown.size > 0;

/** What to do when a place comes into sight: the visit of features/reading.ts. */
export function onGuildChatShown(visit: () => void): void {
  seen = visit;
}
