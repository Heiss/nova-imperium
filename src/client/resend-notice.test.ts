import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideResending, showResending, showSending } from './resend-notice.ts';
import { resendingText, SENDING_TEXT } from './logic/resend-texts.ts';

interface Note {
  id: string;
  className: string;
  textContent: string;
  roles: string[];
  remove: () => void;
}

describe('the notice while a lost action is sent again (#482, D3)', () => {
  let notes: Note[];

  beforeEach(() => {
    notes = [];
    vi.stubGlobal('document', {
      getElementById: (id: string) =>
        notes.find((note) => note.id === id) ?? null,
      createElement: (): Note => {
        const note: Note & {
          setAttribute: (name: string, value: string) => void;
        } = {
          id: '',
          className: '',
          textContent: '',
          roles: [],
          remove: () => void notes.splice(notes.indexOf(note), 1),
          setAttribute: (_name, value) => void note.roles.push(value),
        };
        return note;
      },
      body: { appendChild: (note: Note) => (notes.push(note), note) },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('says „Wird gesendet …“ first and the repetition in the same note', () => {
    expect(SENDING_TEXT).toBe('Wird gesendet …');
    showSending();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toBe(SENDING_TEXT);
    showResending(1, 3);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toBe(resendingText(1, 3));
  });

  it('says which repetition runs, with the words of the owner', () => {
    expect(resendingText(2, 3)).toBe(
      'Wird erneut gesendet … (Versuch 2 von 3)',
    );
  });

  it('shows one note that the next repetition updates, as a status', () => {
    showResending(1, 3);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toBe(resendingText(1, 3));
    expect(notes[0]!.className).toBe('toast');
    expect(notes[0]!.roles).toEqual(['status']);
    showResending(2, 3);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toBe(resendingText(2, 3));
  });

  it('removes the note, and nothing when there is none', () => {
    hideResending();
    showResending(3, 3);
    hideResending();
    expect(notes).toHaveLength(0);
    hideResending();
  });
});
