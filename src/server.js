import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';

if (existsSync('.env')) process.loadEnvFile('.env');
const dir = process.env.DATA_DIR || './data'; mkdirSync(dir, { recursive: true });

// Problems also go to a file, so they can be looked up after the window is closed. It starts over at 1 MB and keeps one older file.
const log = join(dir, 'errors.log'); const toScreen = console.error;
console.error = (...a) => {
  toScreen(...a);
  try { if (existsSync(log) && statSync(log).size > 1e6) renameSync(log, `${log}.old`); appendFileSync(log, `${new Date().toISOString()} ${format(...a)}\n`); } catch { /* a full disk must not stop the app */ }
};
for (const kind of ['uncaughtException', 'unhandledRejection']) process.on(kind, (e) => { console.error('Stopped by an unexpected error:', e); process.exit(1); });

const { openDb } = await import('./db.js');
const { createApp } = await import('./app.js');
const { startBackups } = await import('./backup.js');
const { keepFeeds, dropOldFeeds } = await import('./net.js');

const port = Number(process.env.PORT || 4310), host = process.env.HOST || '127.0.0.1'; const db = openDb(dir);
const server = createApp(db).listen(port, host, () => { startBackups(db, dir); keepFeeds(join(dir, 'cache')); dropOldFeeds(); setInterval(dropOldFeeds, 1800_000).unref(); console.log(`Job Finder is running. Open http://localhost:${port} in your browser.`); });
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Job Finder may already be running at http://localhost:${port}` : e.message); process.exit(1); });

let closing = false;
const close = () => { if (closing) return; closing = true; server.close(); server.closeAllConnections(); db.close(); process.exit(0); };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, close);
