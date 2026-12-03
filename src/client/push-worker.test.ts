// The worker of Web Push and of the offline shell (#482 D4): the network
// first, the kept shell only when the network fails, nothing of the game's
// calls; the cache is named by the build, an older one goes; its views are
// those of the pushes. The worker file is run as the browser runs it, in a
// scope of its listed with the parts of a worker faked.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync('src/client/static/push-worker.js', 'utf8');
const ORIGIN = 'https://nova.example';
const BUILD = 'nova-build-0123456789abcdef';
const SHELL = [
  '/',
  '/app.0123456789abcdef.js',
  '/style.0123456789abcdef.css',
  '/fonts/a.0123456789abcdef.woff2',
];

interface Wait {
  waitUntil?: (work: Promise<unknown>) => void;
}
interface Ask {
  request: { url: string; method: string; mode: string };
  respondWith: (answer: Promise<unknown>) => void;
}
type Listener = (event: never) => void;

/** A worker made from the source, its build and its shell put in as the build puts them. */
function worker(options: { network: 'up' | 'down'; kept?: string[] }) {
  const caches = new Map<string, Map<string, string>>();
  for (const name of ['old-build', BUILD]) caches.set(name, new Map());
  for (const address of options.kept ?? [])
    caches.get(BUILD)!.set(address, `kept ${address}`);
  const added: string[] = [];
  const listeners = new Map<string, Listener>();
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (name: string, listener: Listener) =>
      listeners.set(name, listener),
    skipWaiting: () => Promise.resolve(),
    registration: { showNotification: () => Promise.resolve() },
  };
  const opened = (name: string) => ({
    addAll: (urls: string[]) => {
      added.push(...urls);
      return Promise.resolve();
    },
    match: (address: string) =>
      Promise.resolve(caches.get(name)?.get(new URL(address, ORIGIN).href)),
  });
  const context = {
    self: scope,
    ['URL']: URL,
    clients: { claim: () => Promise.resolve(), openWindow: () => undefined },
    caches: {
      open: (name: string) => Promise.resolve(opened(name)),
      keys: () => Promise.resolve([...caches.keys()]),
      delete: (name: string) => Promise.resolve(caches.delete(name)),
    },
    fetch: (request: { url: string }) =>
      options.network === 'up'
        ? Promise.resolve(`network ${request.url}`)
        : Promise.reject(new TypeError('Failed to fetch')),
  };
  const code = SOURCE.replace(
    "const build = 'nova-build-0000000000000000';",
    `const build = '${BUILD}';`,
  ).replace(
    "const shell = '/'.split(' ');",
    `const shell = '${SHELL.join(' ')}'.split(' ');`,
  );
  runInNewContext(code, context);
  /** The answer of the worker to a request, or null when it leaves the request alone. */
  function answerTo(address: string, mode = 'no-cors', method = 'GET') {
    let answer: Promise<unknown> | null = null;
    const event: Ask = {
      request: { url: `${ORIGIN}${address}`, method, mode },
      respondWith: (given) => {
        answer = given;
      },
    };
    listeners.get('fetch')?.(event as never);
    return answer;
  }
  /** Runs a lifecycle event and waits for its work. */
  async function lifecycle(name: string): Promise<void> {
    let work: Promise<unknown> = Promise.resolve();
    const event: Wait = { waitUntil: (given) => void (work = given) };
    listeners.get(name)?.(event as never);
    await work;
  }
  return { answerTo, lifecycle, caches, added, listeners };
}

describe('the shell of the offline page (#482 D4)', () => {
  it('keeps the page, the script, the style and the fonts of the build when it is installed', async () => {
    const started = worker({ network: 'up' });
    await started.lifecycle('install');
    expect(started.added).toEqual(SHELL);
  });

  it('drops the cache of every other build when it is activated, and keeps its listed', async () => {
    const started = worker({ network: 'up' });
    await started.lifecycle('activate');
    expect([...started.caches.keys()]).toEqual([BUILD]);
  });

  it('serves the network while it answers, also when it holds a file', async () => {
    const started = worker({ network: 'up', kept: [`${ORIGIN}/`] });
    await expect(started.answerTo('/', 'navigate')).resolves.toBe(
      `network ${ORIGIN}/`,
    );
    await expect(started.answerTo('/app.0123456789abcdef.js')).resolves.toBe(
      `network ${ORIGIN}/app.0123456789abcdef.js`,
    );
  });

  it('serves the kept page to a page load without a network, whatever the address after it', async () => {
    const started = worker({ network: 'down', kept: [`${ORIGIN}/`] });
    await expect(started.answerTo('/', 'navigate')).resolves.toBe(
      `kept ${ORIGIN}/`,
    );
    await expect(started.answerTo('/?view=fleet', 'navigate')).resolves.toBe(
      `kept ${ORIGIN}/`,
    );
  });

  it('serves the kept script, style and fonts without a network', async () => {
    const started = worker({
      network: 'down',
      kept: SHELL.map((address) => ORIGIN + address),
    });
    for (const address of SHELL.slice(1))
      await expect(started.answerTo(address)).resolves.toBe(
        `kept ${ORIGIN}${address}`,
      );
  });

  it('fails like the network when it holds nothing of the request', async () => {
    const started = worker({ network: 'down' });
    await expect(started.answerTo('/', 'navigate')).rejects.toThrow(TypeError);
  });

  it('leaves everything else to the browser: the calls of the game, the health check, lazy scripts, other pages, posts, other origins', async () => {
    const started = worker({
      network: 'down',
      kept: SHELL.map((address) => ORIGIN + address),
    });
    for (const address of [
      '/api/state',
      '/api/news',
      '/healthz',
      '/assets/LevelTable.0123456789abcdef.js',
      '/push-worker.js',
      '/manifest.webmanifest',
    ])
      expect(started.answerTo(address)).toBeNull();
    expect(started.answerTo('/other', 'navigate')).toBeNull();
    expect(started.answerTo('/', 'navigate', 'POST')).toBeNull();
    expect(
      started.answerTo('/app.0123456789abcdef.js', 'no-cors', 'POST'),
    ).toBeNull();
  });
});

describe('the views of the worker', () => {
  /** The quoted names of a list in a source. */
  const quoted = (text: string): string[] =>
    [...text.matchAll(/'([a-z]+)'/g)].map(([, name]) => name!);

  it('are the views a push opens (src/server/push-store.ts)', () => {
    const kinds = /export type PushKind =([^;]+);/.exec(
      readFileSync('src/server/push-store.ts', 'utf8'),
    )![1]!;
    const listed = /const views = \[([^\]]+)\]/.exec(SOURCE)![1]!;
    expect(quoted(listed).sort()).toEqual(quoted(kinds).sort());
  });
});
