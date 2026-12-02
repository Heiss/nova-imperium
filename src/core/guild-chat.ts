// The guild chat (#169): its limits and the pure rules of a message. Shared
// by the server, which checks every message, and the guild view, which
// shows only what the own rank may do. See okf/features/guild-chat.md.
import { isBelow, type RankRule } from './guild-ranks.ts';
import { switchSetting } from './live-switch.ts';
import type { RoundSetting } from './round.ts';
import { CHAT_EVENT_LISTS } from './chat-events/events.gen.ts';
import { ownedOnce } from './owned-once.ts';

/**
 * The heading of these settings in the admin panel (#357), the name the game
 * uses for the feature: the menu, the Lexicanum page and the changelog entry „Gilden“ [V].
 */
export const roundHeading = 'Gilden';

/**
 * Guilds with their chat in this round (#191), a setting of the round
 * (#283); existing universes start with guilds on. Live since #579 (owner,
 * 2026-12-01): switched off, the actions are refused and the view is
 * hidden, the guilds stay; a new round without guilds still deletes them
 * (src/server/db/repos/guilds.ts) [V: the texts]. The export under this
 * name registers it (#310, src/core/round.ts).
 */
const guildsSwitch = switchSetting({
  key: 'roundGuilds',
  explain: {
    text: 'An: Gilden mit Chat und Rängen. Aus: Ihre Aktionen sind gesperrt und die Ansicht ist verborgen; die Gilden bleiben mit Mitgliedern, Rängen und Chat erhalten, und eine Gilde zählt nicht als Bund für Wache stellen und Verbandsangriff. Eine neue Runde leert alle Gilden-Chats; eine neue Runde ohne Gilden löscht alle Gilden.',
  },
  name: 'guilds',
  label: 'Gilden (mit Chat)',
  order: 30,
  refusal: 'Bitte auswählen, ob Gilden an sind.',
  note: 'Eine neue Runde leert alle Gilden-Chats. Ohne Gilden werden alle Gilden mit Mitgliedern, Bewerbungen, Rängen und Chat gelöscht.',
});

/** Whether the round has guilds (#191, #579). */
export const guildsOn = guildsSwitch.isOn;

export const roundSettings = [
  guildsSwitch.setting,
] as const satisfies readonly RoundSetting[];

/** Longest message in characters, plain text (issue #169, kept by the owner). */
export const MAX_CHAT_TEXT = 1000;
/** Messages each guild keeps, events included (owner, 2026-11-14, D6). */
export const CHAT_HISTORY = 500;
/** One message per member in this many milliseconds (the example of issue #169: 1 per 2 s). */
export const CHAT_INTERVAL = 2000;

/** How a message counts: by characters (code points), as SQLite's length(). */
export const chatLength = (text: string): number => [...text].length;

/** A message of 1 to MAX_CHAT_TEXT characters; the text is cleaned already. */
export function chatTextError(text: string): 'empty' | 'length' | null {
  if (!text) return 'empty';
  return chatLength(text) > MAX_CHAT_TEXT ? 'length' : null;
}

/**
 * Whether `actor` may delete a message (#169 D2 and the order of #163 D4):
 * it needs the right „Chatnachrichten löschen“, and the author stands below
 * it, as for every action on a member, or is the actor itself. A former
 * member and a deleted account have no rank and stand lowest (`Infinity`).
 */
export function canDeleteChat(
  actor: RankRule,
  own: boolean,
  author: number,
): boolean {
  return (
    actor.rights.includes('chat-delete') &&
    (own || isBelow(actor.position, author))
  );
}

/**
 * `sendGuildChat` (#214): the right „Chat schreiben“; a text (`text` the
 * body as the server cleaned it, anything but a string is empty) of 1 to
 * MAX_CHAT_TEXT characters; and the pause CHAT_INTERVAL since the member's
 * last message at `last` (none: undefined).
 */
export function sendChatError(
  actor: RankRule,
  text: unknown,
  now: number,
  last: number | undefined,
): 'right' | 'empty' | 'length' | 'wait' | null {
  if (!actor.rights.includes('chat-write')) return 'right';
  if (typeof text !== 'string') return 'empty';
  const error = chatTextError(text);
  if (error) return error;
  return now - (last ?? -Infinity) < CHAT_INTERVAL ? 'wait' : null;
}

/** A message of the chat as the checks see it: its kind, own, the place of its author. */
export interface ChatTarget {
  kind: string;
  own: boolean;
  author: number;
}

/**
 * `deleteGuildChat` (#214): the right „Chatnachrichten löschen“, a message
 * of the own guild (`message`, else undefined), no event, and `canDeleteChat`.
 */
export function deleteChatError(
  actor: RankRule,
  message: ChatTarget | undefined,
): 'right' | 'message' | 'event' | 'lower' | null {
  if (!actor.rights.includes('chat-delete')) return 'right';
  if (!message) return 'message';
  if (message.kind !== 'message') return 'event';
  return canDeleteChat(actor, message.own, message.author) ? null : 'lower';
}

/** `seeGuildChat` (#214): the right „Chat lesen“. */
export const seeChatError = (actor: RankRule): 'right' | null =>
  actor.rights.includes('chat-read') ? null : 'right';

/**
 * The event messages, written by the server and never deleted (#169 D3,
 * D4): a member joined, left or was removed, a member has a new rank, and
 * the launch of an attack on a member (owner, 2026-11-14 and 2026-11-15).
 */
export type ChatEventKind = (typeof CHAT_EVENT_LISTS)[number][1][number]['key'];

/** What a line of an event is made of: the names resolved, plain text (#426). */
interface EventWords {
  /** The name of the member, capitalised. */
  who: string;
  name: string;
  text: string;
  attacker: string;
  arrival: string;
}

/** What a file of src/core/chat-events declares for an event (#426). */
interface EventEntry {
  key: string;
  /** The place of the kind: the kinds go by ascending order. */
  order: number;
  /** The line of the event in the chat. */
  sentence: (words: EventWords) => string;
}

/** The modules as the generated list gives them: `[name in the folder, chatEvents]`. */
type ListedEvents = readonly (readonly [string, readonly EventEntry[]])[];

/** The kind of an ordinary message of the chat, which no event may take. */
const MESSAGE_KIND = 'message';

/**
 * The events of all modules by ascending order (#426); a key or an order
 * defined twice stops the start with both files named, and so does an empty
 * key or the key of the messages.
 */
export function assembleEvents(listed: ListedEvents): readonly EventEntry[] {
  const once = ownedOnce('Chat event');
  const entries = listed.flatMap(([name, events]) =>
    events.map((event) => ({
      file: `src/core/chat-events/${name}.ts`,
      event,
    })),
  );
  for (const { file, event } of entries) {
    if (event.key === '')
      throw new Error(`A chat event in ${file} has an empty key.`);
    // „message“ is the kind of an ordinary message of the chat.
    if (event.key === MESSAGE_KIND)
      throw new Error(
        `Chat event ${MESSAGE_KIND} in ${file} takes the kind of the messages.`,
      );
    if (!Number.isFinite(event.order))
      throw new Error(`Chat event ${event.key} in ${file} has no order.`);
    once('key', event.key, file);
    once('order', String(event.order), file);
  }
  return entries.map((e) => e.event).sort((a, b) => a.order - b.order);
}

const EVENTS = assembleEvents(CHAT_EVENT_LISTS);

/** The kind whose sentence an unknown kind gets: the rank, as before #426. */
const FALLBACK_KIND = 'rank';

/** Each kind registers itself in a file of src/core/chat-events (#426). */
export const CHAT_EVENTS: readonly ChatEventKind[] = EVENTS.map(
  (e) => e.key as ChatEventKind,
);

export const isChatEvent = (v: unknown): v is ChatEventKind =>
  (CHAT_EVENTS as readonly unknown[]).includes(v);

/** An event as the chat shows it. */
export interface ChatEvent {
  kind: ChatEventKind;
  /** The member it is about; null once that account is deleted. */
  name: string | null;
  /** The new rank of „rank“, the target of „attack“; empty otherwise. */
  text: string;
  /** The attacker of „attack“; null or missing once that account is deleted. */
  attacker?: string | null;
}

/** A deleted name in an event (owner, 2026-11-15), as in a message (D7). */
const FORMER = 'ehemaliges Mitglied';
/** A deleted attacker: not a member, so the name the fleet arrival uses. */
const UNKNOWN = 'Unbekannt';

/**
 * The sentence of an event (owner, 2026-11-15): „Anna ist der Gilde
 * beigetreten.“ and „⚔ Angriff auf [1:27:11] (Vex → Lea), Ankunft 20:15“;
 * `arrival` is the time of the arrival as the browser shows it. Plain text:
 * the view escapes it.
 */
export function chatEventText(e: ChatEvent, arrival: string): string {
  const name = e.name ?? FORMER;
  const who = name.charAt(0).toUpperCase() + name.slice(1);
  // A kind the registry does not know (an older bundle, a kind dropped while
  // its rows remain) reads as the rank, as before #426: the chat log never
  // breaks on it, and it adds no text of its own.
  const event =
    EVENTS.find((x) => x.key === e.kind) ??
    EVENTS.find((x) => x.key === FALLBACK_KIND)!;
  return event.sentence({
    who,
    name,
    text: e.text,
    attacker: e.attacker ?? UNKNOWN,
    arrival,
  });
}

/**
 * Whether the chat has a message of another, or an event, newer than the
 * member's last visit to the page of its guild (owner, 2026-11-15): the red
 * mark on „Gilden“. `seen` is the id of the newest message of that visit.
 */
export const chatUnread = (
  messages: readonly { id: number; own: boolean }[],
  seen: number,
): boolean => chatUnreadCount(messages, seen) > 0;

/**
 * How many of them there are: the count of the tab „Gilde“ (#496, Q5 [V]:
 * the same entries as the mark, events included).
 */
export const chatUnreadCount = (
  messages: readonly { id: number; own: boolean }[],
  seen: number,
): number => messages.filter((m) => !m.own && m.id > seen).length;
