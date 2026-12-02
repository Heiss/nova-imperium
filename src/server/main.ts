// Entry point of the server process: reads the settings, starts, stops cleanly.
import './private-files.ts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.ts';
import { readBuild } from './http/build.ts';
import { WrongDataKey } from './data-key.ts';
import { loadNews } from './news.ts';
import { startServer } from './server.ts';

const loaded = loadConfig(process.env, (f) => readFileSync(f, 'utf8'));
if ('errors' in loaded) {
  console.error('Nova Imperium does not start, the settings are invalid:');
  for (const e of loaded.errors) console.error(`  - ${e}`);
  process.exit(1);
}
const { config } = loaded;
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const running = await startServer({
  cfg: config,
  publicDir: path.join(root, 'dist/public'),
  news: loadNews(root),
  build: readBuild(root),
}).catch((e: unknown) => {
  // A key that opens nothing stored: a clear message, no stack trace, no restart loop of a half-started server.
  if (!(e instanceof WrongDataKey)) throw e;
  console.error(e.message);
  return process.exit(1);
});
console.log(
  running.ctx
    ? `Nova Imperium listens on http://${config.host}:${running.port} (public address ${config.publicUrl}, ` +
        `mail ${config.smtp ? 'on' : 'off'})`
    : `Nova Imperium answers "Wartung" on port ${running.port}: the database was not migrated (reason above). ` +
        'Fix the cause and restart the container.',
);
const stop = (): void => {
  console.log('Stopping …');
  void running.stop().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
