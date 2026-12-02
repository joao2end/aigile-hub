import { listProviders } from '../../core/agent/conversations.ts';
import { loadKey } from '../../core/agent/keys.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const { database } = await useHub();
  return listProviders({ anthropic: await loadKey(database.db, person.id), project: person.integrations.anthropic_api_key });
});
