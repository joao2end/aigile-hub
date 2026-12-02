// Secrets that people hand to the hub (for now, their own Anthropic API key), sealed with
// AES-256-GCM under a master key that exists only in the server's environment (AIGILE_SECRET_KEY).
// The database keeps only the sealed text: a copy of the database alone does not reveal the key.
// Each secret is bound to its owner and purpose (associated data), so a sealed value copied to
// another account does not open.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const VERSION = 'v1';

/** The master key, or undefined when the hub has none (then nobody can store a secret). */
export function masterKey(raw: string | undefined): Buffer | undefined {
  const value = raw?.trim();
  if (!value || value.length < 32) return undefined;
  return createHash('sha256').update(value).digest();
}

export function seal(plain: string, key: Buffer, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`;
}

/** The plain text, or undefined when the value was sealed with another key or context. */
export function unseal(sealed: string, key: Buffer, context: string): string | undefined {
  const [version, payload] = sealed.split('.');
  if (version !== VERSION || !payload) return undefined;
  const raw = Buffer.from(payload, 'base64url');
  if (raw.length < 29) return undefined;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}
