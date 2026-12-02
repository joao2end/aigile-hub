// The signed-in person's saved conversations with the chat agent in this project, most recent first.
import { isBusy } from '../../../core/agent/conversations.ts';
import { listConversations } from '../../../core/agent/store.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const { database } = await useHub();
  const rows = await listConversations(database.db, person.project.id, person.name);
  return rows.map((r) => ({ ...r, busy: isBusy(r.id) }));
});
