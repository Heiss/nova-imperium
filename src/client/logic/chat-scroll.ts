// Where a chat log stays (#496, PR #500): at its newest line while the player
// has not scrolled up, also when it comes into sight (a tab, the window) and
// when new lines come; where the player put it otherwise. The views of the
// page keep their place over a render with `keepChatScroll` of dom.ts; this
// is the rule of a log that lives outside a render (the window, a hidden tab).

/** Within this many pixels of the end the log counts as at its end. */
const SLACK = 4;

/** Whether a log with these lengths shows its newest line. */
export const atEnd = (box: {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}): boolean => box.scrollTop + box.clientHeight >= box.scrollHeight - SLACK;
