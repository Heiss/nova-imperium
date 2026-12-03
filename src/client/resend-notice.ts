// The notice while a lost action is sent again (#482, D3; owner, 2026-12-03):
// one note over the game that shows which repetition is running, is updated by
// the next one and goes when the call has ended. The buttons stay as they are.
import { resendingText } from './logic/resend-texts.ts';

const NOTE_ID = 'resend-note';

/** Shows the notice, or updates the one that is there. */
export function showResending(attempt: number, total: number): void {
  const note =
    document.getElementById(NOTE_ID) ??
    document.body.appendChild(noteElement());
  note.textContent = resendingText(attempt, total);
}

/** Removes the notice when there is one. */
export function hideResending(): void {
  document.getElementById(NOTE_ID)?.remove();
}

function noteElement(): HTMLElement {
  const note = document.createElement('div');
  note.id = NOTE_ID;
  note.className = 'toast';
  note.setAttribute('role', 'status');
  return note;
}
