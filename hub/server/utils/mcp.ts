// MCP over HTTP (Streamable HTTP, JSON answers, no session): POST /mcp is the whole hub for the
// caller's role, POST /mcp/<server> one server. The caller is identified by an AI token, and the
// token says which project it works on: an assistant never sees another project of the hub.
import type { H3Event } from 'h3';
import { memberByApiToken } from '../core/auth.ts';
import { ACCESS } from '../core/hub.ts';
import { loadIntegrations } from '../core/integrations.ts';

const MAX_BODY = 1024 * 1024;

export async function handleMcp(event: H3Event, kind: string) {
  const { hubFor, database } = await useHub();
  const token = /^Bearer\s+(.+)$/i.exec(getRequestHeader(event, 'authorization') ?? '')?.[1];
  const person = await memberByApiToken(database.db, token);
  if (!person) {
    setResponseHeader(event, 'WWW-Authenticate', 'Bearer');
    throw createError({ statusCode: 401, statusMessage: 'Token ausente ou inválido. Crie um token na página Tokens do hub.' });
  }
  if (kind !== 'all' && !ACCESS[person.role]?.includes(kind)) {
    throw createError({ statusCode: 403, statusMessage: `O acesso de ${person.name} (${person.role}) não inclui o servidor ${kind}.` });
  }
  const raw = await readRawBody(event, 'utf8');
  if ((raw?.length ?? 0) > MAX_BODY) throw createError({ statusCode: 413, statusMessage: 'Mensagem grande demais.' });
  let message: any;
  try {
    message = JSON.parse(raw ?? '');
  } catch {
    setResponseStatus(event, 400);
    return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } };
  }
  const hub = hubFor(person.project, await loadIntegrations(database.db, person.project.id));
  const batch = Array.isArray(message);
  const replies = [];
  for (const msg of batch ? message : [message]) {
    const out = await hub.rpc(msg, person.caller, 'mcp', kind);
    if (out) replies.push(out);
  }
  if (!replies.length) {
    setResponseStatus(event, 202);
    return '';
  }
  return batch ? replies : replies[0];
}
