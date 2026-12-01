// The fake GitHub of the E2E suite (#549; owner, 2026-12-01): the device flow
// and the issues of the error reports, on 127.0.0.1, so the admin connection
// and a report run end to end without github.com. Every request is appended
// as a JSON line to a file the tests read; the first poll of a device code
// is pending, the second gives a token that does not expire.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';

/** One request the fake received. */
export interface GithubCall {
  method: string;
  path: string;
  body: Record<string, unknown>;
}

const read = (req: IncomingMessage): Promise<Record<string, unknown>> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
    });
  });

/** The answer of the fake to one request. */
function answer(
  call: GithubCall,
  base: string,
  state: { polls: number; issues: string[] },
): [number, unknown] {
  if (call.path === '/login/device/code')
    return [
      200,
      {
        device_code: 'dev-e2e',
        user_code: 'E2E-0001',
        verification_uri: `${base}/login/device`,
        expires_in: 900,
        interval: 1,
      },
    ];
  if (call.path === '/login/oauth/access_token')
    return state.polls++ === 0
      ? [200, { error: 'authorization_pending' }]
      : [200, { access_token: 'ghu_e2e', token_type: 'bearer' }];
  if (call.path.startsWith('/search/issues')) return [200, { items: [] }];
  if (call.path.endsWith('/issues') && call.method === 'POST') {
    state.issues.push(String(call.body.title));
    return [201, { number: state.issues.length }];
  }
  if (call.path.endsWith('/comments')) return [201, {}];
  return [404, { message: 'Not Found' }];
}

export function startFakeGithub(port: number, file: string): Promise<void> {
  const base = `http://127.0.0.1:${port}`;
  const state = { polls: 0, issues: [] as string[] };
  const server = createServer((req, res) => {
    void read(req).then((body) => {
      const call = { method: req.method ?? 'GET', path: req.url ?? '/', body };
      appendFileSync(file, `${JSON.stringify(call)}\n`);
      const [status, json] = answer(call, base, state);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

/** Every request the fake received so far. */
export const githubCalls = (file: string): GithubCall[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as GithubCall)
    : [];
