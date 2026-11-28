// Where a chat log stays (#496, PR #500).
import { expect, it } from 'vitest';
import { atEnd } from './chat-scroll.ts';

it('is at its end within 4 px of the newest line', () => {
  const box = (scrollTop: number) => ({
    scrollTop,
    clientHeight: 100,
    scrollHeight: 300,
  });
  expect(atEnd(box(200))).toBe(true);
  expect(atEnd(box(196))).toBe(true);
  expect(atEnd(box(195))).toBe(false);
  expect(atEnd(box(0))).toBe(false);
  // A log without overflow is at its end.
  expect(atEnd({ scrollTop: 0, clientHeight: 100, scrollHeight: 100 })).toBe(
    true,
  );
});
