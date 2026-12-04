// Static files of the client from the built folder (dist/public).
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** The file below `root` for a URL path, or null if it would leave `root`. */
export function resolveStatic(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = path.join(
    root,
    path.normalize(decoded).replace(/^([/\\])+/, ''),
  );
  return file.startsWith(root + path.sep) ? file : null;
}

const notFound: StaticFile = {
  status: 404,
  type: 'text/plain; charset=utf-8',
  body: 'Nicht gefunden',
};

export interface StaticFile {
  status: number;
  type: string;
  body: Buffer | string;
}

/**
 * A file of the build that carries the build id in its name (`/app.<id>.js`,
 * `/assets/<Name>.<id>.js`, `/style.<id>.css`, `/fonts/<name>.<id>.woff2`, named
 * by vite.config.ts): the same name is the same bytes for ever.
 */
export const IMMUTABLE =
  /^\/(?:(?:app|assets\/[\w-]+)\.[0-9a-f]{16}\.js|style\.[0-9a-f]{16}\.css|fonts\/[\w-]+\.[0-9a-f]{16}\.woff2)$/;

/** The year a file of a build may be kept (#482 D1; owner, 2026-12-03). */
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

/** The ETag of a body: a strong one, its SHA-256 (the first 27 characters of base64url). */
const etagOf = (body: Buffer | string): string =>
  `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;

/** Whether an `If-None-Match` names the ETag (a list, weak validators, `*`). */
function matches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(',')
    .map((part) => part.trim().replace(/^W\//, ''))
    .some((part) => part === '*' || part === etag);
}

export interface CachedFile extends StaticFile {
  headers: Record<string, string>;
}

/**
 * A static file with its caching (#482 D1; owner, 2026-12-03): a file that
 * has the build id in its name is `immutable`; any other file found (the
 * page, the worker of Web Push, the icons) is `no-cache` with an
 * ETag, and a request that has that ETag gets 304 without the body. What is
 * not found has no ETag.
 */
export function cachedStatic(
  file: StaticFile,
  urlPath: string,
  ifNoneMatch: string | undefined,
): CachedFile {
  if (file.status !== 200)
    return { ...file, headers: { 'cache-control': 'no-cache' } };
  if (IMMUTABLE.test(urlPath))
    return { ...file, headers: { 'cache-control': IMMUTABLE_CACHE } };
  const etag = etagOf(file.body);
  const headers = { 'cache-control': 'no-cache', etag };
  return matches(ifNoneMatch, etag)
    ? { status: 304, type: file.type, body: '', headers }
    : { ...file, headers };
}

export async function loadStatic(
  root: string,
  urlPath: string,
): Promise<StaticFile> {
  const file = resolveStatic(root, urlPath);
  if (!file)
    return { status: 403, type: 'text/plain; charset=utf-8', body: 'Verboten' };
  // A source map is never served, also where a build left one (#622).
  if (path.extname(file) === '.map') return notFound;
  try {
    const body = await readFile(file);
    return {
      status: 200,
      type: MIME[path.extname(file)] ?? 'application/octet-stream',
      body,
    };
  } catch {
    return notFound;
  }
}
