// Puts a daily backup back. The current database is kept beside it.
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { backupDir, listBackups } from '../src/backup.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const dir = process.env.DATA_DIR || './data'; const all = listBackups(dir); const day = process.argv[2]; const name = `job-finder-${day}.db`;
const stop = (m) => { console.error(m); process.exit(1); };
if (!all.includes(name)) stop(`${day ? `There is no backup for ${day}.` : 'Choose a day.'} ${all.length ? `Backups: ${all.map((f) => f.slice(11, 21)).join(', ')}\nUse: npm run restore-backup -- ${all.at(-1).slice(11, 21)}` : 'No backups were made yet.'}`);
if (await fetch(`http://127.0.0.1:${process.env.PORT || 4310}/healthz`).then(() => true, () => false)) stop('Job Finder is running. Close it first, then run this again.');
const from = join(backupDir(dir), name); const check = new DatabaseSync(from, { readOnly: true }); const ok = check.prepare('PRAGMA integrity_check').get().integrity_check === 'ok'; check.close();
if (!ok) stop('That backup is damaged. Choose another day.');
const live = join(dir, 'job-finder.db'); const aside = `${live}.before-restore-${Date.now()}`;
for (const end of ['', '-wal', '-shm']) if (existsSync(live + end)) renameSync(live + end, aside + end);
copyFileSync(from, live); console.log(`Restored the backup from ${day}. The database it replaced is ${aside}`);
