/* global caches, clients, self */
// The worker of Web Push and of the offline shell (#482 D4; owner,
// 2026-12-03): the page, its script, its style and its fonts of this build
// are kept, and shown only when the network fails. vite.config.ts (nameWorker)
// puts the build id and the file names of the build into the two lines below
// (`build`, `shell`; the file names are separated by a space);
// the build id is the name of the cache, so every build is a new worker, and
// the activation of a worker drops the cache of every other build.
const build = 'nova-build-0000000000000000';
const shell = '/'.split(' ');

const views = [
  'buildings',
  'research',
  'shipyard',
  'fleet',
  'messages',
  'guilds',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(build)
      .then((cache) => cache.addAll(shell))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== build)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => clients.claim()),
  );
});

/** Whether the worker answers this request when the network does not: the page and the files of the shell. */
function inShell(request) {
  const address = new URL(request.url);
  if (request.method !== 'GET' || address.origin !== self.location.origin)
    return false;
  return request.mode === 'navigate'
    ? address.pathname === '/'
    : shell.includes(address.pathname);
}

/** The network first; the kept file only when the network fails (no answer at all, not an error answer). */
async function fromNetworkOrShell(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const kept = await (
      await caches.open(build)
    ).match(request.mode === 'navigate' ? '/' : request.url);
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  if (inShell(event.request))
    event.respondWith(fromNetworkOrShell(event.request));
});

self.addEventListener('push', (event) => {
  const { title, view, tag } = event.data?.json() ?? {};
  if (typeof title !== 'string' || !views.includes(view)) return;
  event.waitUntil(
    self.registration.showNotification('Nova Imperium', {
      body: title,
      icon: '/icon-192.png',
      tag,
      data: view,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const view = event.notification.data;
  if (views.includes(view))
    event.waitUntil(clients.openWindow('/?view=' + view));
});
