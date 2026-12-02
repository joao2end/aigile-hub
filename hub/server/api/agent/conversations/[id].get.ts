// One saved conversation with everything said and done in it. Only its owner can read it, in the
// project it belongs to.
import { isBusy } from '../../../core/agent/conversations.ts';
import { findConversation, messagesOf } from '../../../core/agent/store.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const id = getRouterParam(event, 'id') ?? '';
  const { database } = await useHub();
  const conv = await findConversation(database.db, id);
  if (!conv || conv.person !== person.name || conv.projectId !== person.project.id) throw createError({ statusCode: 404, statusMessage: 'Conversa não encontrada.' });
  const messages = await messagesOf(database.db, id);
  return {
    id: conv.id, title: conv.title, provider: conv.provider, model: conv.model, createdAt: conv.createdAt, updatedAt: conv.updatedAt,
    busy: isBusy(conv.id),
    messages,
  };
});
