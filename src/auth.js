import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const DAY = 86400000;
const sha = (s) => createHash('sha256').update(s).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}

export async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':').map((x) => Buffer.from(x, 'hex'));
  return timingSafeEqual(await scrypt(password, salt, 64), key);
}

// Checked when an email is unknown, so that both cases take the same time.
export const decoyHash = await hashPassword(randomBytes(16).toString('hex'));

export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(sha(token), userId, Date.now() + 30 * DAY);
  return token;
}

export const readSession = (db, token) => token && db.prepare(
  'SELECT u.id, u.email, u.confirmed FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?',
).get(sha(token), Date.now());

export const endSession = (db, token) => token && db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(token));

// One-time links sent by email. A new one replaces the last of its kind, and only a hash is stored.
export function createLink(db, userId, kind) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM email_links WHERE expires < ? OR (user_id = ? AND kind = ?)').run(Date.now(), userId, kind);
  db.prepare('INSERT INTO email_links VALUES (?, ?, ?, ?)').run(sha(token), userId, kind, Date.now() + (kind === 'reset' ? DAY / 24 : DAY));
  return token;
}
export const useLink = (db, token, kind) => db.prepare('DELETE FROM email_links WHERE token = ? AND kind = ? AND expires > ? RETURNING user_id').get(sha(String(token || '')), kind, Date.now())?.user_id;

export function rateLimiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return true; }
    return ++h.n <= max;
  };
}
