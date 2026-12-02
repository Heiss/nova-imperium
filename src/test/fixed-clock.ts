// The second run of the unit suite (owner, 2026-12-01, #552): with
// NOVA_TEST_NOW (an ISO time) every test starts at that time instead of the
// real clock, and the CI sets a time zone far from UTC with it, so a test
// that reads the clock or the time zone of the machine fails there and not
// on the first day of a month (#539). Without the variable nothing changes.
// The date is faked only in this process: a script a test starts reads the
// real clock, and its tests pass the time on (e.g. RELEASE_NOW).
import { afterEach, beforeEach, vi } from 'vitest';

const fixed = process.env.NOVA_TEST_NOW;

if (fixed) {
  const at = new Date(fixed);
  if (Number.isNaN(at.getTime()))
    throw new Error(`NOVA_TEST_NOW is no time: ${fixed}`);
  beforeEach(() => {
    vi.setSystemTime(at);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}
