// The caching of the static files (#482 D1; owner, 2026-12-03): a script that
// has the build id in its name is immutable, every other file found is
// revalidated with an ETag and answers 304 to a request that has it.
import { describe, expect, it } from 'vitest';
import { start } from '../../test/http.ts';
import { cachedStatic, IMMUTABLE, type StaticFile } from './static.ts';

const found = (
  body: string,
  type = 'text/html; charset=utf-8',
): StaticFile => ({
  status: 200,
  type,
  body,
});

const BUILD_ID = '0123456789abcdef';

describe('the files that carry the build id', () => {
  it.each([
    `/app.${BUILD_ID}.js`,
    `/assets/LevelTable.${BUILD_ID}.js`,
    `/assets/Lexicanum-Panel.${BUILD_ID}.js`,
    `/style.${BUILD_ID}.css`,
    `/fonts/eb-garamond-latin-400-italic.${BUILD_ID}.woff2`,
  ])('are immutable: %s', (name) => {
    expect(IMMUTABLE.test(name)).toBe(true);
    const file = cachedStatic(found('x', 'text/javascript'), name, undefined);
    expect(file.headers).toEqual({
      'cache-control': 'public, max-age=31536000, immutable',
    });
    expect(file.status).toBe(200);
  });

  it.each([
    '/app.js',
    '/style.css',
    '/push-worker.js',
    '/index.html',
    `/app.${BUILD_ID}.css`,
    `/style.${BUILD_ID}.js`,
    `/style.${BUILD_ID}.css.map`,
    `/fonts/cinzel.woff2`,
    `/fonts/OFL-Cinzel.txt`,
    `/fonts/sub/cinzel.${BUILD_ID}.woff2`,
    `/other/style.${BUILD_ID}.css`,
    `/app.${BUILD_ID.slice(1)}.js`,
    `/app.${BUILD_ID.toUpperCase()}.js`,
    `/other/app.${BUILD_ID}.js`,
    `/assets/sub/app.${BUILD_ID}.js`,
    `/app.${BUILD_ID}.js.map`,
    `/assets/LevelTable.${BUILD_ID}.js.map`,
  ])('are the only immutable names: %s is not', (name) => {
    expect(IMMUTABLE.test(name)).toBe(false);
  });

  it('are served whole also to a request with an ETag: there is none to match', () => {
    const file = cachedStatic(
      found('x', 'text/javascript'),
      `/app.${BUILD_ID}.js`,
      '*',
    );
    expect(file.status).toBe(200);
    expect(file.body).toBe('x');
  });
});

describe('every other file that is found', () => {
  const page = found('<html></html>');

  it('is revalidated with an ETag of its bytes', () => {
    const first = cachedStatic(page, '/index.html', undefined);
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('no-cache');
    expect(first.headers['etag']).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    const again = cachedStatic(page, '/', undefined);
    expect(again.headers['etag']).toBe(first.headers['etag']);
    expect(
      cachedStatic(found('<html>x</html>'), '/', undefined).headers['etag'],
    ).not.toBe(first.headers['etag']);
  });

  it('answers 304 without the body to the ETag it sent, in the forms a browser or a proxy sends it', () => {
    const etag = cachedStatic(page, '/', undefined).headers['etag']!;
    for (const header of [etag, `W/${etag}`, `"other", ${etag}`, '*']) {
      const file = cachedStatic(page, '/', header);
      expect(file.status).toBe(304);
      expect(file.body).toBe('');
      expect(file.headers).toEqual({ 'cache-control': 'no-cache', etag });
      expect(file.type).toBe(page.type);
    }
  });

  it('answers 200 with the body to another ETag or none', () => {
    for (const header of ['"other"', '', 'W/"other"', undefined])
      expect(cachedStatic(page, '/', header).status).toBe(200);
  });

  it('has no ETag for what is not found or refused, and is not cached', () => {
    for (const status of [403, 404]) {
      const file = cachedStatic(
        { status, type: 'text/plain; charset=utf-8', body: 'x' },
        '/nope',
        '*',
      );
      expect(file.status).toBe(status);
      expect(file.headers).toEqual({ 'cache-control': 'no-cache' });
    }
  });
});

describe('the server', () => {
  it('sends the page with an ETag, and 304 to a repeat that has it', async () => {
    const { call } = await start();
    const first = await call('GET', '/');
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-cache');
    const etag = first.headers.get('etag')!;
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    const again = await call('GET', '/', undefined, { 'if-none-match': etag });
    expect(again.status).toBe(304);
    expect(again.text).toBe('');
    expect(again.headers.get('etag')).toBe(etag);
    // The security headers go with the 304 as with every answer.
    expect(again.headers.get('x-content-type-options')).toBe('nosniff');
    const other = await call('GET', '/', undefined, {
      'if-none-match': '"other"',
    });
    expect(other.status).toBe(200);
  });

  it('does not cache what it does not find', async () => {
    const { call } = await start();
    const missing = await call('GET', '/nope.html');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-cache');
    expect(missing.headers.get('etag')).toBeNull();
  });
});
