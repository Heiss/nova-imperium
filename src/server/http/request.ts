// Reading requests: JSON body with a size limit, cookies, the client address.
import type { IncomingMessage } from 'node:http';
import { GameError } from '../game/context.ts';

const MAX_BODY = 65536;

/** A body over the limit: answered once with 413, then the connection is closed (#621). */
export class BodyTooLarge extends GameError {
  constructor() {
    super('Anfrage zu groß.');
  }
}

export function readJson(
  req: IncomingMessage,
  limit = MAX_BODY,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      // Over the limit the first chunk rejects once; what follows is dropped
      // unread and the handler closes the connection (#621).
      if (over) return;
      size += c.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        reject(new BodyTooLarge());
      } else chunks.push(c);
    });
    req.on('end', () => {
      const value = parse(Buffer.concat(chunks).toString('utf8'));
      if (isRecord(value)) resolve(value);
      else reject(new GameError('Ungültige Anfrage.'));
    });
    req.on('error', reject);
  });
}

/** An empty body is an empty object; broken JSON is undefined. */
function parse(text: string): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function cookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of header?.split(';') ?? []) {
    const part = raw.trim();
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      out.set(
        part.slice(0, i).trim(),
        decodeURIComponent(part.slice(i + 1).trim()),
      );
    } catch {
      // a broken cookie is ignored
    }
  }
  return out;
}

/**
 * The address of the client. Behind Caddy (NOVA_TRUST_PROXY=1) it is the
 * X-Real-IP that Caddy sets from the trusted proxies; otherwise the socket.
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  const real = req.headers['x-real-ip'];
  if (trustProxy && typeof real === 'string' && real.trim()) return real.trim();
  return req.socket.remoteAddress ?? 'unknown';
}
