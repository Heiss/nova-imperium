// The notice of a page without a connection (#482 D4): the text of #409, one
// notice, a question to the health check every 15 seconds and when the
// browser is online again, one start of the page when the server answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Node {
  id?: string;
  className?: string;
  textContent?: string;
  attrs: Record<string, string>;
  setAttribute(name: string, value: string): void;
  remove(): void;
}

let page: Node | null;
let offline: typeof import('./offline.ts');
let healthz: () => Promise<Response>;
let online: () => void;

beforeEach(async () => {
  vi.resetModules();
  offline = await import('./offline.ts');
  vi.useFakeTimers();
  page = null;
  online = () => undefined;
  vi.stubGlobal('document', {
    querySelector: (selector: string) =>
      selector === '#offline' ? page : null,
    createElement: () => {
      const node: Node = {
        attrs: {},
        setAttribute(name, value) {
          node.attrs[name] = value;
        },
        remove() {
          page = null;
        },
      };
      return node;
    },
    body: {
      prepend: (node: Node) => {
        page = node;
      },
    },
  });
  vi.stubGlobal('window', {
    addEventListener: (name: string, listener: () => void) => {
      if (name === 'online') online = listener;
      if (name === 'load') listener();
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(() => healthz()),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const answer =
  (status: number, headers: Record<string, string> = {}) =>
  async () =>
    new Response('{}', { status, headers });
const down = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch');
};

describe('the text', () => {
  it('is the one of #409, in a status', () => {
    healthz = down;
    offline.showOffline();
    expect(page!.textContent).toBe(
      'Keine Verbindung zum Server. Aktionen werden erst wieder gesendet, wenn die Verbindung zurück ist.',
    );
    expect(page!.attrs.role).toBe('status');
    expect(offline.isOffline()).toBe(true);
  });

  it('is one notice however often it is shown', () => {
    healthz = down;
    offline.showOffline();
    const first = page;
    offline.showOffline();
    expect(page).toBe(first);
  });
});

describe('no answer', () => {
  it('is the TypeError of a fetch without a connection, no refusal of the server', () => {
    expect(offline.hasNoAnswer(new TypeError('Failed to fetch'))).toBe(true);
    expect(offline.hasNoAnswer(new Error('Bitte einloggen.'))).toBe(false);
    expect(offline.hasNoAnswer(undefined)).toBe(false);
  });
});

describe('the way back', () => {
  it('asks every 15 seconds and starts the page once when the server answers', async () => {
    const start = vi.fn();
    offline.whenReconnected(start);
    healthz = down;
    offline.showOffline();
    await vi.advanceTimersByTimeAsync(30000);
    expect(start).not.toHaveBeenCalled();
    expect(page).not.toBeNull();
    healthz = answer(200);
    await vi.advanceTimersByTimeAsync(15000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(page).toBeNull();
    expect(offline.isOffline()).toBe(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('asks at once when the browser is online again, and keeps one chain of questions', async () => {
    const start = vi.fn();
    offline.whenReconnected(start);
    healthz = down;
    offline.showOffline();
    online();
    online();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15000);
    expect(fetch).toHaveBeenCalledTimes(2);
    healthz = answer(200);
    online();
    await vi.advanceTimersByTimeAsync(0);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('takes the error of a proxy in front of a server that is down for no answer', async () => {
    const start = vi.fn();
    offline.whenReconnected(start);
    healthz = answer(502);
    offline.showOffline();
    await vi.advanceTimersByTimeAsync(15000);
    expect(start).not.toHaveBeenCalled();
    expect(page).not.toBeNull();
  });

  it('starts the page when the server tells of its maintenance: the banner of the maintenance takes over', async () => {
    const start = vi.fn();
    offline.whenReconnected(start);
    healthz = answer(503, { 'nova-maintenance': '1' });
    offline.showOffline();
    await vi.advanceTimersByTimeAsync(15000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(page).toBeNull();
  });

  it('shows the notice again when the connection is lost again', async () => {
    healthz = answer(200);
    offline.whenReconnected(() => undefined);
    offline.showOffline();
    await vi.advanceTimersByTimeAsync(15000);
    expect(page).toBeNull();
    healthz = down;
    offline.showOffline();
    expect(page).not.toBeNull();
    await vi.advanceTimersByTimeAsync(15000);
    expect(page).not.toBeNull();
  });
});

describe('the shell', () => {
  it('registers the worker once the page has loaded, and plays on when the browser has none', () => {
    const register = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { serviceWorker: { register } });
    offline.keepShell();
    expect(register).toHaveBeenCalledWith('/push-worker.js');
    vi.stubGlobal('navigator', {});
    expect(() => offline.keepShell()).not.toThrow();
  });

  it('plays on when the registration is refused', async () => {
    const register = vi.fn(() => Promise.reject(new Error('refused')));
    vi.stubGlobal('navigator', { serviceWorker: { register } });
    offline.keepShell();
    await vi.advanceTimersByTimeAsync(0);
    expect(register).toHaveBeenCalledTimes(1);
  });
});
