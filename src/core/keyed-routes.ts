// The routes whose server handler runs a request once per key of #450
// (`keys.once`): the game actions and the writes of the admin. The server
// ignores the header `Idempotency-Key` on every other route, so a call to one
// of those must never be sent again (a login, a registration, a password or a
// mail would run twice). The client sends a lost call again only to these
// routes (logic/transport.ts); a test of the server keeps the list equal to
// the routes that call `keys.once` (src/server/http/keyed-routes.test.ts).
export const KEYED_ROUTES: readonly string[] = [
  '/api/action',
  '/api/admin/invite',
  '/api/admin/revoke',
  '/api/admin/announce',
  '/api/admin/moderate',
  '/api/admin/moon',
  '/api/admin/bot-check',
  '/api/admin/totp-reset',
  '/api/admin/delete-account',
];

/** Whether a call to this address (query and fragment ignored) runs once per key on the server. */
export const isKeyedRoute = (address: string): boolean =>
  KEYED_ROUTES.includes(address.split(/[?#]/)[0] ?? '');
