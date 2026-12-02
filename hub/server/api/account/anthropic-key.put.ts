// Saves the account's own Anthropic key, sealed (server/core/secrets.ts), after Anthropic accepts it.
import Anthropic from '@anthropic-ai/sdk';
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
  // The cheapest call that proves the key works; it costs no tokens. AIGILE_SKIP_KEY_CHECK=1 is for
  // tests without network only.
  if (process.env.AIGILE_SKIP_KEY_CHECK !== '1') {
    try {
      await new Anthropic({ apiKey: key, authToken: null, timeout: 10_000, maxRetries: 0 }).models.list({ limit: 1 });
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401 || status === 403) throw createError({ statusCode: 400, statusMessage: 'A Anthropic recusou esta chave. Confira se ela está ativa no console da Anthropic.' });
      throw createError({ statusCode: 502, statusMessage: 'Não deu para conferir a chave com a Anthropic agora. Tente de novo em instantes.' });
    }
  }
  const { database, audit } = await useHub();
  const hint = await saveKey(database.db, account.id, key);
  await audit({ caller: { name: account.name, role: 'team' }, via: 'ui', action: 'account:anthropic-key', args: { saved: true }, ok: true });
  return { hint };
});
