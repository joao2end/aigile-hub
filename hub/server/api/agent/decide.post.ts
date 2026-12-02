// The person allows or refuses a tool call that writes to the hub.
import { AgentError, decide } from '../../core/agent/conversations.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const body = await readBody<{ conversationId?: string; callId?: string; allow?: boolean }>(event);
  if (!body?.conversationId || !body.callId || typeof body.allow !== 'boolean') throw createError({ statusCode: 400, statusMessage: 'Informe a conversa, a chamada e a decisão.' });
  try {
    decide(person.caller, body.conversationId, body.callId, body.allow);
  } catch (err) {
    if (err instanceof AgentError) throw createError({ statusCode: err.status, statusMessage: err.message });
    throw err;
  }
  return { ok: true };
});
