// A running server must not jump from Berlin to UTC with the update that made
// the night protection follow `TZ` (#519): until then it held in Berlin, so
// `compose.yaml` passes `TZ` with Europe/Berlin as its default.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the time zone of the Compose stack (#519)', () => {
  it('passes TZ to the game with Europe/Berlin as its default', () => {
    const compose = readFileSync('compose.yaml', 'utf8');
    expect(compose).toMatch(/^\s+TZ: \$\{TZ:-Europe\/Berlin\}$/m);
  });

  it('names the same default in .env.example and the operator docs', () => {
    expect(readFileSync('.env.example', 'utf8')).toContain('TZ=Europe/Berlin');
    expect(readFileSync('docs/operations.md', 'utf8')).toContain(
      '`Europe/Berlin` unless set',
    );
  });
});
