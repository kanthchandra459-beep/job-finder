// For the person who runs the app: sets a new random password for one account.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const email = (process.argv[2] || '').trim().toLowerCase(); const db = openDb();
const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
if (!user) { console.error('No account has that email. Use: npm run reset-password -- you@example.com'); process.exit(1); }
const password = randomBytes(9).toString('base64url');
db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await hashPassword(password), user.id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
console.log(`New password for ${email}: ${password}\nSign in with it, then change it under Account.`);
