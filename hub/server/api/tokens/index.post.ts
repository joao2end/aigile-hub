// A new token for one of the person's AI assistants, for the project they have open. It is shown
// once; the hub keeps its hash.
import { createApiToken } from '../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const { label } = await readBody<{ label?: string }>(event);
  const { database } = await useHub();
  const created = await createApiToken(database.db, person, String(label ?? '').trim());
  await person.hub.audit({ caller: person.caller, via: 'ui', action: 'token:create', args: { label, prefix: created.prefix }, ok: true });
  return created;
});
