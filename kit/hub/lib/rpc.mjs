// Minimal Model Context Protocol server (tools and prompts), with no dependencies. The same handler
// answers over stdio (newline-delimited JSON-RPC 2.0, here) and over HTTP (lib/http.mjs).
import { createInterface } from 'node:readline';
import { samePerson } from './store.mjs';

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/**
 * tools: [{ name, description, inputSchema, handler(args) -> string, actor? }]
 * `actor` names the argument that says who is acting. When the caller is identified (`person`),
 * that argument is filled with their name, and a call in someone else's name is refused.
 * prompts: [{ name, description, arguments, text(args) -> string }], optional.
 */
export function createHandler({ name, version, instructions, tools, prompts = [], person }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const promptByName = new Map(prompts.map((p) => [p.name, p]));
  return async function handle(msg) {
    const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
    if (msg.id === undefined || !msg.method) return undefined; // a notification or a client's reply: nothing to answer
    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: PROTOCOLS.includes(msg.params?.protocolVersion) ? msg.params.protocolVersion : PROTOCOLS[0],
          capabilities: prompts.length ? { tools: {}, prompts: {} } : { tools: {} },
          serverInfo: { name, version },
          instructions,
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: tools.map(({ name: n, description, inputSchema }) => ({ name: n, description, inputSchema })) });
      case 'prompts/list':
        return reply({ prompts: prompts.map(({ name: n, description, arguments: args }) => ({ name: n, description, arguments: args })) });
      case 'prompts/get': {
        const prompt = promptByName.get(msg.params?.name);
        if (!prompt) return fail(-32602, `Unknown prompt: ${msg.params?.name}`);
        return reply({ description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text: prompt.text(msg.params.arguments ?? {}) } }] });
      }
      case 'tools/call': {
        const tool = byName.get(msg.params?.name);
        if (!tool) return fail(-32602, `Unknown tool: ${msg.params?.name}`);
        try {
          const args = { ...(msg.params.arguments ?? {}) };
          if (person && tool.actor) {
            if (args[tool.actor] && !samePerson(args[tool.actor], person)) {
              throw new Error(`Você está identificado como ${person} e não pode registrar em nome de ${args[tool.actor]}.`);
            }
            args[tool.actor] = person;
          }
          for (const key of tool.inputSchema.required ?? []) {
            if (args[key] === undefined || args[key] === '') throw new Error(`Falta o campo obrigatório: ${key}`);
          }
          return reply({ content: [{ type: 'text', text: String(await tool.handler(args)) }] });
        } catch (err) {
          return reply({ content: [{ type: 'text', text: `Erro: ${err.message}` }], isError: true });
        }
      }
      default:
        return fail(-32601, `Method not found: ${msg.method}`);
    }
  };
}

export function serveStdio(config) {
  const handle = createHandler(config);
  const rl = createInterface({ input: process.stdin });
  // Messages are answered one at a time, in the order they arrive.
  let queue = Promise.resolve();
  const answer = async (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const out = await handle(msg);
    if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
  };
  rl.on('line', (line) => { queue = queue.then(() => answer(line)); });
}

// ---------- small schema helpers ----------

const prop = (type, description, extra = {}) => ({ type, description, ...extra });
export const str = (description, extra) => prop('string', description, extra);
export const list = (description, items = { type: 'string' }) => prop('array', description, { items });
export const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
