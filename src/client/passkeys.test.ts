// The browser side of WebAuthn is loaded when a passkey is used, not with the
// page (#482, D6; owner, 2026-11-28).
import { describe, expect, it, vi } from 'vitest';

const library = vi.hoisted(() => ({
  loaded: vi.fn(),
  startRegistration: vi.fn(async () => ({ id: 'created' })),
  startAuthentication: vi.fn(async () => ({ id: 'asserted' })),
}));

vi.mock('./webauthn-library.ts', () => {
  library.loaded();
  return {
    startRegistration: library.startRegistration,
    startAuthentication: library.startAuthentication,
  };
});

describe('the passkeys of the browser (#482, D6)', () => {
  const request = vi.fn(async (address: string) =>
    address.endsWith('/options')
      ? { options: { challenge: 'x' }, ceremony: 'c1' }
      : { done: true },
  );

  it('load the library at the first use, not with the module', async () => {
    const { addPasskey, signInWithPasskey } = await import('./passkeys.ts');
    expect(library.loaded).not.toHaveBeenCalled();
    await addPasskey(request, 'geheim');
    expect(library.loaded).toHaveBeenCalledTimes(1);
    expect(library.startRegistration).toHaveBeenCalledWith({
      optionsJSON: { challenge: 'x' },
    });
    expect(request).toHaveBeenCalledWith('/api/passkeys/register', {
      ceremony: 'c1',
      response: { id: 'created' },
    });
    await signInWithPasskey(request, true);
    expect(library.loaded).toHaveBeenCalledTimes(1);
    expect(library.startAuthentication).toHaveBeenCalledWith({
      optionsJSON: { challenge: 'x' },
    });
    expect(request).toHaveBeenCalledWith('/api/passkeys/login', {
      ceremony: 'c1',
      response: { id: 'asserted' },
      remember: true,
    });
  });
});
