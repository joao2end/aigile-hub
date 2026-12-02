import { AgentError, stop } from '../../core/agent/conversations.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const body = await readBody<{ conversationId?: string }>(event);
  if (!body?.conversationId) throw createError({ statusCode: 400, statusMessage: 'Informe a conversa.' });
  try {
    stop(person.caller, body.conversationId);
  } catch (err) {
    if (err instanceof AgentError) throw createError({ statusCode: err.status, statusMessage: err.message });
    throw err;
  }
  return { ok: true };
});
