// What the journal of the round keeps of the input of an action (#235, owner
// 2026-11-20: central capture at the entry points). An ALLOW-LIST per action
// and field: a field that is not listed is never stored, so a secret, a free
// text or an account name of a new action cannot get into the history of the
// round by accident (the guard test `journal.test.ts` fails when a field an
// action reads has no entry). Each action declares its entry in its feature
// (`input({ journal })`, src/core/actions/, #582). Four kinds of field:
//   keep      an id, a key, a number, a switch or a place: stored as sent
//             (strings up to 64 characters, nested lists and objects of the
//             same, at most 400 characters of JSON; more is stored as its size);
//   length    a free text (a name, a description, a chat message): only the
//             number of its characters, never the text;
//   seat      an account id: the seat of that account in the round, so the
//             pseudonym of a deleted account applies;
//   seatByName  an account name: the seat of the account of that name.
// Not listed on purpose: passwords, codes, tokens, e-mail addresses (no action
// takes a token or an e-mail address; the password of the abandon action of
// #224 is the only secret), the guild tag typed to confirm a dissolution.
import type { JournalField } from '../../core/action-input.ts';
import { type ActionName, DECLARED_ACTIONS } from '../../core/actions.ts';
import type { Ctx } from './context.ts';
import { playerNamed } from './player-named.ts';

type Field = JournalField;
/** `scalars`: every field of the input that is a number or a switch (the rules of a round, the settings). */
type Spec = Readonly<Record<string, Field>> | 'scalars';

/**
 * The input fields of every action, by action name; `{}` is an action
 * without input. Each action declares its rule in its feature, next to its
 * input (`input({ journal })`, core/action-input.ts, #582), so every action
 * has one, checked by the compiler.
 */
export const INPUT: Readonly<Record<ActionName, Spec>> = Object.fromEntries(
  Object.entries(DECLARED_ACTIONS).map(([name, { journal }]) => [
    name,
    journal,
  ]),
) as Record<ActionName, Spec>;

/** The entries by any name a request may carry. */
const SPECS: Readonly<Record<string, Spec>> = INPUT;

const MAX_TEXT = 64;
const MAX_JSON = 400;

const isScalar = (v: unknown): v is number | boolean | null =>
  v === null || typeof v === 'number' || typeof v === 'boolean';

/** A value as the journal keeps it: scalars, short strings, nested lists and objects of them. */
function kept(v: unknown, depth = 0): unknown {
  if (isScalar(v)) return v;
  if (typeof v === 'string')
    return v.length <= MAX_TEXT ? v : { len: v.length };
  if (depth >= 3 || typeof v !== 'object') return undefined;
  if (Array.isArray(v)) return v.map((x) => kept(x, depth + 1) ?? null);
  const entries = Object.entries(v).map(([k, x]) => [k, kept(x, depth + 1)]);
  return Object.fromEntries(entries.filter(([, x]) => x !== undefined));
}

/** `kept`, and its size when the JSON is longer than the bound. */
function bounded(v: unknown): unknown {
  const k = kept(v);
  if (k === undefined) return undefined;
  const size = JSON.stringify(k).length;
  return size <= MAX_JSON ? k : { size };
}

/** How one field of the input is stored, or undefined when it is not. */
function storedField(
  ctx: Ctx,
  seatOf: (id: string) => number | null,
  how: Field | undefined,
  value: unknown,
): unknown {
  if (how === 'keep') return bounded(value);
  if (typeof value !== 'string') return undefined;
  if (how === 'length') return value.length;
  if (how === 'seat') return seatOf(value);
  if (how === 'seatByName') {
    const other = playerNamed(ctx, value);
    return other ? seatOf(other.id) : null;
  }
  return undefined;
}

const specOf = (type: string): Spec =>
  Object.hasOwn(SPECS, type) ? SPECS[type]! : {};

/**
 * The fields of a request body that are no input of the action: its type, and
 * the newest message of the open conversation the browser names in every
 * request (`pmAfter`, Q32, #226), a number the rules of a round would keep.
 * Its name, `pm`, is a string no rule keeps.
 */
const NOT_INPUT: ReadonlySet<string> = new Set(['type', 'pmAfter']);

/** The input of an action as the journal keeps it; the field `type` is the cause and not part of it. */
export function inputOf(
  ctx: Ctx,
  seatOfAccount: (id: string) => number | null,
  type: string,
  d: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const spec = specOf(type);
  const one = (field: string, value: unknown): unknown => {
    if (spec === 'scalars') return isScalar(value) ? value : undefined;
    const how = Object.hasOwn(spec, field) ? spec[field] : undefined;
    return storedField(ctx, seatOfAccount, how, value);
  };
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(d)) {
    const stored = NOT_INPUT.has(field) ? undefined : one(field, value);
    if (stored !== undefined && stored !== null) out[field] = stored;
  }
  return out;
}

/** The string values of the fields that are not stored as they were sent: a refusal must not quote them. */
export function hiddenTexts(
  type: string,
  d: Readonly<Record<string, unknown>>,
): string[] {
  const spec = specOf(type);
  // The rules of a round (`'scalars'`) list no field: the entries of that
  // string are its characters, none of which is `'keep'`.
  const kept = new Set(
    Object.entries(spec)
      .filter(([, how]) => how === 'keep')
      .map(([field]) => field),
  );
  return Object.entries(d)
    .filter(
      ([field, value]) =>
        field !== 'type' &&
        typeof value === 'string' &&
        value.length >= 2 &&
        !kept.has(field),
    )
    .map(([, value]) => value as string);
}
