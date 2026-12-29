// Keeps a copy of the database for each of the last seven days the app ran.
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const NAME = /^job-finder-\d{4}-\d{2}-\d{2}\.db$/; const KEEP = 7;
export const backupDir = (dir) => join(dir, 'backups');
export const listBackups = (dir) => { try { return readdirSync(backupDir(dir)).filter((f) => NAME.test(f)).sort(); } catch { return []; } };

export function backup(db, dir, day = new Date().toISOString().slice(0, 10)) {
  const name = `job-finder-${day}.db`; if (listBackups(dir).includes(name)) return null;
  mkdirSync(backupDir(dir), { recursive: true }); const part = join(backupDir(dir), 'unfinished.db'); rmSync(part, { force: true });
  db.prepare('VACUUM INTO ?').run(part); renameSync(part, join(backupDir(dir), name)); // a half-written copy never gets a backup's name
  for (const old of listBackups(dir).slice(0, -KEEP)) rmSync(join(backupDir(dir), old));
  return name;
}

export function startBackups(db, dir) {
  const run = () => { try { backup(db, dir); } catch (e) { console.error('Backup failed:', e.message); } };
  run(); return setInterval(run, 3600_000).unref();
}
