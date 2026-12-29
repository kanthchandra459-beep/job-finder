// Encrypts the saved AI keys. The secret sits beside the database, not in it, so a copy or backup of the database alone doesn't reveal them.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function secret(dir) {
  if (process.env.SECRET_KEY) {
    if (process.env.SECRET_KEY.length < 32) throw new Error('SECRET_KEY must have at least 32 characters.');
    return createHash('sha256').update(process.env.SECRET_KEY).digest();
  }
  if (dir === ':memory:') return randomBytes(32);
  const file = join(dir, 'secret.key');
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  const key = Buffer.from(readFileSync(file, 'utf8').trim(), 'hex');
  if (key.length !== 32) throw new Error(`${file} is damaged. Restore it, or delete it and add the AI key again.`);
  return key;
}

export function openVault(dir) {
  const key = secret(dir);
  return {
    seal(text) {
      const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
    },
    // null when it was sealed with another secret, such as after moving only the database.
    open(sealed) {
      try {
        const b = Buffer.from(sealed.slice(3), 'base64'); const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 }); d.setAuthTag(b.subarray(12, 28));
        return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
      } catch { return null; }
    },
  };
}
