// The hub over HTTP (MCP Streamable HTTP, JSON answers, no session, no server-initiated
// stream). POST /mcp is the whole hub for the caller's role: one entry in any MCP client.
// With `panel`, it also serves the study panel (lib/panel.mjs) at /painel.
// POST /mcp/<server> is one server alone. Every call carries the caller's token, so the hub
// knows who is acting and what that person may reach. Put it behind TLS when it leaves the machine.
import { createServer } from 'node:http';
import { ACCESS, personByToken } from './config.mjs';

const MAX_BODY = 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * handlerFor(kind, person) returns the JSON-RPC handler of one server ('all' for the whole hub)
 * for one caller, or undefined when the server does not exist. Tool handlers write to the hub in one synchronous
 * stretch, so concurrent requests never interleave their writes.
 */
export function createHttpServer({ config, handlerFor, allowedOrigins = [], panel }) {
  return createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
      res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', ...headers });
      res.end(text);
    };
    try {
      const url = new URL(req.url, 'http://hub');
      if (req.method === 'GET' && url.pathname === '/health') return send(200, 'ok');

      // A browser page on another site must not reach the hub with someone's token.
      const origin = req.headers.origin;
      const sameHost = origin && URL.canParse(origin) && new URL(origin).host === req.headers.host;
      if (origin && !sameHost && !allowedOrigins.includes(origin)) return send(403, 'Origem não permitida.');

      const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1];
      if (panel && (url.pathname === '/' || url.pathname.startsWith('/painel'))) {
        if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/painel')) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(panel.html());
        }
        if (req.method === 'GET' && url.pathname === '/painel/estado') {
          const person = personByToken(config, token);
          if (!person) return send(401, 'Token ausente ou inválido.', { 'WWW-Authenticate': 'Bearer' });
          if (person.role !== 'team') return send(403, 'O painel mostra o hub do time; o cliente vê o canal dele (my_panel).');
          return send(200, panel.state());
        }
        if (panel.demo && req.method === 'GET' && url.pathname === '/painel/demo') return send(200, { people: panel.demo.people, now: panel.demo.store.now().toISOString() });
        if (panel.demo && req.method === 'POST' && url.pathname === '/painel/demo/dia') return send(200, { today: panel.demo.nextDay(), now: panel.demo.store.now().toISOString() });
        return send(404, 'Página não encontrada.');
      }

      const path = /^\/mcp(?:\/([a-z]+))?\/?$/.exec(url.pathname);
      if (!path) return send(404, 'Use POST /mcp.');
      const kind = path[1] ?? 'all';
      if (req.method !== 'POST') return send(405, 'Use POST.', { Allow: 'POST' });

      const person = personByToken(config, token);
      if (!person) return send(401, 'Token ausente ou inválido.', { 'WWW-Authenticate': 'Bearer' });
      if (kind !== 'all' && !ACCESS[person.role].includes(kind)) return send(403, `O acesso de ${person.name} (${person.role}) não inclui o servidor ${kind}.`);
      const handle = handlerFor(kind, person);
      if (!handle) return send(404, `Servidor desconhecido: ${kind}.`);

      let message;
      try {
        message = JSON.parse(await readBody(req));
      } catch {
        return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }
      const batch = Array.isArray(message);
      const replies = [];
      for (const msg of batch ? message : [message]) {
        const out = await handle(msg);
        if (out) replies.push(out);
      }
      if (replies.length === 0) return send(202); // notifications only
      return send(200, batch ? replies : replies[0]);
    } catch (err) {
      return send(500, `Erro interno: ${err.message}`);
    }
  });
}
