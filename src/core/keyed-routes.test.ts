import { describe, expect, it } from 'vitest';
import { isKeyedRoute, KEYED_ROUTES } from './keyed-routes.ts';

describe('keyed routes (#450, #772)', () => {
  it('are exactly the action and the writes of the admin', () => {
    expect(KEYED_ROUTES).toEqual([
      '/api/action',
      '/api/admin/invite',
      '/api/admin/revoke',
      '/api/admin/announce',
      '/api/admin/moderate',
      '/api/admin/moon',
      '/api/admin/bot-check',
      '/api/admin/totp-reset',
      '/api/admin/delete-account',
    ]);
  });

  it('knows each of them, with a query or a fragment', () => {
    for (const route of KEYED_ROUTES) {
      expect(isKeyedRoute(route)).toBe(true);
      expect(isKeyedRoute(`${route}?a=1`)).toBe(true);
      expect(isKeyedRoute(`${route}#top`)).toBe(true);
    }
  });

  it('knows no other route and no empty address', () => {
    for (const other of ['', '/api/login', '/api/action/x', '/api/admin'])
      expect(isKeyedRoute(other), other).toBe(false);
  });
});
