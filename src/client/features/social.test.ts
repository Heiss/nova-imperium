// The handlers of the guild chat (#169) and the buddy list (#227): which
// action each sends, when the draft goes and when the question is asked. The
// fields show the drafts of logic/drafts.svelte.ts (#118, package 8).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetLocks } from '../logic/act-lock.ts';
import { drafts } from '../logic/drafts.svelte.ts';
import { clientFeature } from './social.ts';
import { fakeCtx } from './test-ctx.ts';

type Field = { value: string; focus: ReturnType<typeof vi.fn> };
let fields: Record<string, Field>;
let submit: (e: { target: { id: string }; preventDefault: () => void }) => void;
let confirm: ReturnType<typeof vi.fn>;

const field = (value = ''): Field => ({ value, focus: vi.fn() });

beforeEach(() => {
  resetLocks();
  fields = {};
  confirm = vi.fn(() => true);
  vi.stubGlobal('window', { confirm });
  vi.stubGlobal('document', {
    querySelector: (sel: string) => fields[sel] ?? null,
    addEventListener: (type: string, fn: typeof submit) => {
      if (type === 'submit') submit = fn;
    },
  });
});
afterEach(() => {
  drafts.reset();
  vi.unstubAllGlobals();
});

const acts = (ctx = fakeCtx()) => {
  clientFeature.listen!(ctx);
  return clientFeature.acts(ctx);
};
/** Submits the form with `id`; true when the browser's own submit was stopped. */
const send = (id: string): boolean => {
  const preventDefault = vi.fn();
  submit({ target: { id }, preventDefault });
  return preventDefault.mock.calls.length === 1;
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the guild chat form', () => {
  it('sends the draft, empties it and focuses the field', async () => {
    const ctx = fakeCtx();
    acts(ctx);
    fields['#chat_text'] = field();
    drafts.set('guildChat', 'Hallo');
    expect(send('guildchatform')).toBe(true);
    await settle();
    expect(ctx.act).toHaveBeenCalledWith('sendGuildChat', { text: 'Hallo' });
    expect(drafts.get('guildChat')).toBe('');
    expect(fields['#chat_text']!.focus).toHaveBeenCalledOnce();
  });
  it('keeps the field when the message did not go through', async () => {
    const ctx = fakeCtx({ act: vi.fn(async () => false) });
    acts(ctx);
    fields['#chat_text'] = field();
    drafts.set('guildChat', 'Hallo');
    send('guildchatform');
    await settle();
    expect(drafts.get('guildChat')).toBe('Hallo');
    expect(fields['#chat_text']!.focus).not.toHaveBeenCalled();
  });
  it('keeps a new draft typed while the message was on its way', async () => {
    const input = field();
    fields['#chat_text'] = input;
    drafts.set('guildChat', 'Hallo');
    const ctx = fakeCtx({
      act: vi.fn(async () => {
        drafts.set('guildChat', 'Neuer Entwurf');
        return true;
      }),
    });
    acts(ctx);
    send('guildchatform');
    await settle();
    expect(drafts.get('guildChat')).toBe('Neuer Entwurf');
    expect(input.focus).not.toHaveBeenCalled();
  });
  it('sends once while the message is on its way, two quick Enter (#428)', async () => {
    let done!: (ok: boolean) => void;
    const ctx = fakeCtx({
      act: vi.fn(() => new Promise<boolean>((r) => (done = r))),
    });
    acts(ctx);
    fields['#chat_text'] = field();
    drafts.set('guildChat', 'Hallo');
    // One form, as the page has it: both submits come from it.
    const form = { id: 'guildchatform' };
    submit({ target: form, preventDefault: vi.fn() });
    submit({ target: form, preventDefault: vi.fn() });
    expect(ctx.act).toHaveBeenCalledTimes(1);
    done(true);
    await settle();
    drafts.set('guildChat', 'Noch eine');
    submit({ target: form, preventDefault: vi.fn() });
    expect(ctx.act).toHaveBeenCalledTimes(2);
  });

  it('sends a friend request once while it is on its way (#428)', () => {
    const ctx = fakeCtx({ act: vi.fn(() => new Promise<boolean>(() => {})) });
    acts(ctx);
    drafts.set('friendName', 'Ada');
    const form = { id: 'friendform' };
    submit({ target: form, preventDefault: vi.fn() });
    submit({ target: form, preventDefault: vi.fn() });
    expect(ctx.act).toHaveBeenCalledTimes(1);
  });

  it('ignores the submit of any other form', async () => {
    const ctx = fakeCtx();
    acts(ctx);
    expect(send('other')).toBe(false);
    await settle();
    expect(ctx.act).not.toHaveBeenCalled();
  });
});

describe('deleting a chat message', () => {
  it('asks first and sends the id as a number', () => {
    const ctx = fakeCtx();
    void acts(ctx).guildChatDelete!({ id: '42' });
    expect(confirm).toHaveBeenCalledWith('Nachricht löschen?');
    expect(ctx.act).toHaveBeenCalledWith('deleteGuildChat', { id: 42 });
  });
  it('sends nothing when the question is refused', () => {
    confirm.mockReturnValue(false);
    const ctx = fakeCtx();
    void acts(ctx).guildChatDelete!({ id: '42' });
    expect(ctx.act).not.toHaveBeenCalled();
  });
});

describe('the buddy list', () => {
  it('sends a request with the trimmed name from the form and empties the field', async () => {
    const ctx = fakeCtx();
    acts(ctx);
    drafts.set('friendName', '  Ada ');
    expect(send('friendform')).toBe(true);
    await settle();
    expect(ctx.act).toHaveBeenCalledWith('requestFriend', { name: 'Ada' });
    expect(drafts.get('friendName')).toBe('');
  });
  it('sends nothing without a typed name and keeps the field', async () => {
    const ctx = fakeCtx();
    const a = acts(ctx);
    drafts.set('friendName', '   ');
    await a.friend!({ op: 'request' });
    expect(ctx.act).not.toHaveBeenCalled();
    expect(drafts.get('friendName')).toBe('   ');
  });
  it('keeps the name when the request was refused', async () => {
    const ctx = fakeCtx({ act: vi.fn(async () => false) });
    drafts.set('friendName', 'Ada');
    await acts(ctx).friend!({ op: 'request' });
    expect(drafts.get('friendName')).toBe('Ada');
  });
  it('answers, refuses and cancels without a question and without touching the name field', async () => {
    const ctx = fakeCtx();
    drafts.set('friendName', 'Ada');
    const a = acts(ctx);
    await a.friend!({ op: 'accept', uid: 'u1' });
    await a.friend!({ op: 'refuse', uid: 'u2' });
    await a.friend!({ op: 'cancel', uid: 'u3' });
    expect(ctx.act).toHaveBeenNthCalledWith(1, 'answerFriend', {
      uid: 'u1',
      accept: true,
    });
    expect(ctx.act).toHaveBeenNthCalledWith(2, 'answerFriend', {
      uid: 'u2',
      accept: false,
    });
    expect(ctx.act).toHaveBeenNthCalledWith(3, 'cancelFriend', { uid: 'u3' });
    expect(confirm).not.toHaveBeenCalled();
    expect(drafts.get('friendName')).toBe('Ada');
  });
  it('removes a friend only after the question is confirmed', async () => {
    const ctx = fakeCtx();
    const a = acts(ctx);
    confirm.mockReturnValueOnce(false);
    await a.friend!({ op: 'remove', uid: 'u1' });
    expect(ctx.act).not.toHaveBeenCalled();
    await a.friend!({ op: 'remove', uid: 'u1' });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(ctx.act).toHaveBeenCalledWith('removeFriend', { uid: 'u1' });
  });
  it('sends nothing for an unknown button', async () => {
    const ctx = fakeCtx();
    await acts(ctx).friend!({ op: 'nope' });
    expect(ctx.act).not.toHaveBeenCalled();
  });
});
