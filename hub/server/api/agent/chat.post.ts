// One turn of the chat with the hub's agent, answered as server-sent events (see AgentEvent).
import { AgentError, detach, openConversation, runTurn } from '../../core/agent/conversations.ts';
import { loadKey } from '../../core/agent/keys.ts';
import type { AgentEvent } from '../../core/agent/types.ts';

const MAX_MESSAGE = 8000;

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const body = await readBody<{ conversationId?: string; provider?: string; message?: string }>(event);
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) throw createError({ statusCode: 400, statusMessage: 'Escreva uma mensagem.' });
  if (message.length > MAX_MESSAGE) throw createError({ statusCode: 413, statusMessage: `Mensagem longa demais (máximo ${MAX_MESSAGE} caracteres).` });

  const { database } = await useHub();
  let conv;
  try {
    conv = await openConversation(database.db, person.project.id, person.caller, body.conversationId || undefined, body.provider || undefined, { anthropic: await loadKey(database.db, person.id), project: person.integrations.anthropic_api_key });
  } catch (err) {
    if (err instanceof AgentError) throw createError({ statusCode: err.status, statusMessage: err.message });
    throw err;
  }

  setResponseHeaders(event, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
  const encoder = new TextEncoder();
  let open = true;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (e: AgentEvent) => {
        if (!open) return;
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`)); } catch { open = false; }
      };
      void runTurn(conv, person.hub, database.db, message, emit).finally(() => {
        if (open) { open = false; controller.close(); }
      });
    },
    cancel() {
      // The page closed: the turn finishes and is saved; nobody can approve a write any more.
      open = false;
      detach(conv);
    },
  });
});
