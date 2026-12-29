import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openVault } from './vault.js';

export function openDb(dir = process.env.DATA_DIR || './data') {
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'job-finder.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, created TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS email_links (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS profiles (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL, updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sources (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, source TEXT NOT NULL, data TEXT NOT NULL, fetched INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS matches (
      profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      hidden INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL, PRIMARY KEY (profile_id, job_id));
    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, status TEXT NOT NULL, variants TEXT NOT NULL,
      chosen TEXT, approved_hash TEXT, approved_at TEXT, history TEXT NOT NULL DEFAULT '[]', updated TEXT NOT NULL,
      UNIQUE (profile_id, job_id));
    CREATE TABLE IF NOT EXISTS ai_usage (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, n INTEGER NOT NULL,
      PRIMARY KEY (user_id, day));
    CREATE TABLE IF NOT EXISTS ai_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, monthly REAL NOT NULL, auto INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_spend (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, month TEXT NOT NULL, usd REAL NOT NULL,
      PRIMARY KEY (user_id, month));
    CREATE TABLE IF NOT EXISTS judgements (
      profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      hash TEXT NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (profile_id, job_id));
  `);
  // Changes to databases made by earlier versions.
  if (!db.prepare('PRAGMA table_info(matches)').all().some((c) => c.name === 'closed')) db.exec('ALTER TABLE matches ADD COLUMN closed INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'confirmed')) db.exec('ALTER TABLE users ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 1');
  db.vault = openVault(dir);
  const open = db.prepare("SELECT user_id, key FROM ai_settings WHERE key LIKE 'sk-ant-%'").all();
  for (const r of open) db.prepare('UPDATE ai_settings SET key = ? WHERE user_id = ?').run(db.vault.seal(r.key), r.user_id);
  if (open.length) db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE)'); // leaves no readable copy behind
  return db;
}
