// Saves the account's own Anthropic key, sealed (server/core/secrets.ts), after Anthropic accepts it.
import { checkAnthropicKey, personalKeysEnabled, saveKey } from '../../core/agent/keys.ts';

export default defineEventHandler(async (event) => {
  const account = await requireAccount(event);
  if (!personalKeysEnabled()) throw createError({ statusCode: 400, statusMessage: 'Este hub não guarda chaves pessoais: falta AIGILE_SECRET_KEY no servidor.' });
  const body = await readBody<{ key?: string }>(event);
  let key: string;
  try {
    key = checkAnthropicKey(body?.key);
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: (err as Error).message });
  }
  await verifyAnthropicKey(key);
  const { database, audit } = await useHub();
  const hint = await saveKey(database.db, account.id, key);
  await audit({ caller: { name: account.name, role: 'team' }, via: 'ui', action: 'account:anthropic-key', args: { saved: true }, ok: true });
  return { hint };
});
