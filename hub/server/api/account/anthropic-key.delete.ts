// Removes the account's own Anthropic key from the hub.
import { deleteKey } from '../../core/agent/keys.ts';

export default defineEventHandler(async (event) => {
  const account = await requireAccount(event);
  const { database, audit } = await useHub();
  await deleteKey(database.db, account.id);
  await audit({ caller: { name: account.name, role: 'team' }, via: 'ui', action: 'account:anthropic-key', args: { removed: true }, ok: true });
  return { ok: true };
});
