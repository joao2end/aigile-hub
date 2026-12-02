// Whether the signed-in account has its own Anthropic key in this hub, and a hint of it. The key
// itself never leaves the server.
import { keyHint, personalKeysEnabled } from '../../core/agent/keys.ts';

export default defineEventHandler(async (event) => {
  const account = await requireAccount(event);
  const { database } = await useHub();
  return { enabled: personalKeysEnabled(), hint: (await keyHint(database.db, account.id)) ?? null };
});
