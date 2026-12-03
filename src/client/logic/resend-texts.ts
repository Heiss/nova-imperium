// The words of the notice while a lost action is sent again (#482, D3; owner,
// 2026-12-03; the wording is [V]).

/** The notice 3 s after the click, while no answer has come. */
export const SENDING_TEXT = 'Wird gesendet …';

/** `Wird erneut gesendet … (Versuch 2 von 3)`: the repetition `attempt` of at most `total`. */
export const resendingText = (attempt: number, total: number): string =>
  `Wird erneut gesendet … (Versuch ${attempt} von ${total})`;
