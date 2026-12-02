// A person's own Anthropic API key, for the hub's chat. Sealed in account_keys under the server's
// AIGILE_SECRET_KEY; the browser only ever sees a hint of the last characters.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db.ts';
import * as t from '../schema.ts';
import { masterKey, seal, unseal } from '../secrets.ts';

const PROVIDER = 'anthropic';
const context = (personId: number) => `account-key:${PROVIDER}:${personId}`;

/** Whether this hub can keep personal keys at all (it needs AIGILE_SECRET_KEY). */
export const personalKeysEnabled = (env = process.env) => Boolean(masterKey(env.AIGILE_SECRET_KEY));

export function checkAnthropicKey(value: unknown): string {
  const key = String(value ?? '').trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,250}$/.test(key)) throw new Error('Isso não parece uma chave da API da Anthropic (começa com sk-ant-).');
  return key;
}

export const hintOf = (key: string) => `sk-ant-…${key.slice(-4)}`;

export async function keyHint(db: Db, personId: number): Promise<string | undefined> {
  const [row] = await db.select({ hint: t.accountKeys.hint }).from(t.accountKeys).where(and(eq(t.accountKeys.personId, personId), eq(t.accountKeys.provider, PROVIDER)));
  return row?.hint;
}

export async function saveKey(db: Db, personId: number, key: string, env = process.env) {
  const master = masterKey(env.AIGILE_SECRET_KEY);
  if (!master) throw new Error('Este hub não guarda chaves pessoais: falta AIGILE_SECRET_KEY no servidor.');
  const row = { personId, provider: PROVIDER, sealed: seal(key, master, context(personId)), hint: hintOf(key), updatedAt: new Date().toISOString() };
  await db.insert(t.accountKeys).values(row).onConflictDoUpdate({ target: [t.accountKeys.personId, t.accountKeys.provider], set: { sealed: row.sealed, hint: row.hint, updatedAt: row.updatedAt } });
  return row.hint;
}

export async function deleteKey(db: Db, personId: number) {
  await db.delete(t.accountKeys).where(and(eq(t.accountKeys.personId, personId), eq(t.accountKeys.provider, PROVIDER)));
}

/** The plain key, only on the server and only to call the model; undefined when there is none. */
export async function loadKey(db: Db, personId: number, env = process.env): Promise<string | undefined> {
  const master = masterKey(env.AIGILE_SECRET_KEY);
  if (!master) return undefined;
  const [row] = await db.select({ sealed: t.accountKeys.sealed }).from(t.accountKeys).where(and(eq(t.accountKeys.personId, personId), eq(t.accountKeys.provider, PROVIDER)));
  return row ? unseal(row.sealed, master, context(personId)) : undefined;
}
