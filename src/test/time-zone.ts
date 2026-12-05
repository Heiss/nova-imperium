// A test file that needs the server in a time zone (#519): the night
// protection reads the zone of the process (`TZ`). `inZone` sets it for the
// tests of the enclosing `describe` and restores it afterwards.
import { afterAll, beforeAll } from 'vitest';

export function inZone(zone: string): void {
  let before: string | undefined;
  beforeAll(() => {
    before = process.env['TZ'];
    process.env['TZ'] = zone;
  });
  afterAll(() => {
    if (before === undefined) delete process.env['TZ'];
    else process.env['TZ'] = before;
  });
}
