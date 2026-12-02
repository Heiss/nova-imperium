// `process.umask()` throws in a worker thread ("Setting process.umask() is
// not supported in workers"), and Stryker's Vitest runner and the migration
// worker run code there (#641): importing the modules of the server must not
// set it there. The real processes set it (private-files.test.ts).
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');

/** What importing a module inside a worker thread gives: `ok` or the error. */
function importInWorker(file: string): Promise<string> {
  const url = JSON.stringify(path.join(root, file));
  const code = `
    const { parentPort } = require('node:worker_threads');
    import(${url}).then(
      () => parentPort.postMessage('ok'),
      (e) => parentPort.postMessage('error: ' + e.message),
    );`;
  const worker = new Worker(code, { eval: true });
  return new Promise<string>((resolve, reject) => {
    worker.once('message', (m: string) => resolve(m));
    worker.once('error', reject);
  }).finally(() => void worker.terminate());
}

describe('the modules of the server in a worker thread (#641)', () => {
  it.each(['src/server/private-files.ts', 'src/server/server.ts'])(
    'import %s without an error',
    async (file) => {
      expect(await importInWorker(file)).toBe('ok');
    },
    60_000,
  );
});
