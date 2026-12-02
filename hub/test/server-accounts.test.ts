// End to end, against the built server (pnpm build first), as a team would install it: an empty
// hub, the first account, a project registered in the interface, people invited by link, an AI
// assistant connected by token, and the interface told in real time what the assistant did.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const entry = join(root, '.output/server/index.mjs');
const PORT = 3198;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'uma senha comprida';
let server: ChildProcess;
let dir: string;

before(async () => {
  if (!existsSync(entry)) return;
  dir = mkdtempSync(join(tmpdir(), 'aigile-hub-accounts-'));
  const { AIGILE_SEED: _s, AIGILE_DEV_LOGIN: _d, AIGILE_NOW: _n, ...env } = process.env;
  server = spawn(process.execPath, [entry], {
    cwd: root,
    env: {
      ...env, PORT: String(PORT), HOST: '127.0.0.1', NITRO_PORT: String(PORT), NITRO_HOST: '127.0.0.1',
      AIGILE_PGLITE_DIR: join(dir, 'db'), AIGILE_CONFIG: join(dir, 'no-config.json'), AIGILE_SETUP_TOKEN: 'instalar', AIGILE_PUBLIC_URL: 'https://hub.exemplo.com',
      AIGILE_SIGNUP: 'invite', GITHUB_WEBHOOK_SECRET: '', DATABASE_URL: '',
    },
    stdio: 'pipe',
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${BASE}/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
});

after(() => {
  server?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const skip = !existsSync(entry) && 'run pnpm build first';

const json = { 'Content-Type': 'application/json' };
const post = (path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST') => fetch(`${BASE}${path}`, { method, headers: { ...json, ...headers }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = {}) => fetch(`${BASE}${path}`, { headers });
const cookieOf = (r: Response) => r.headers.getSetCookie().find((c) => c.startsWith('aigile_session='))!.split(';')[0]!;
const rpc = (token: string, name: string, args: object = {}) => post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { Authorization: `Bearer ${token}` }).then((r) => r.json());
const EXAMPLES = ['Dado um pedido pago, quando o cliente cancela em até 7 dias, então recebe o valor de volta', 'Dado um pedido enviado, quando o cliente tenta cancelar, então vê "pedido já enviado"'];

/** Reads a server-sent event stream until an event passes the test, or gives up. */
async function nextEvent(res: Response, wanted: (e: any) => boolean, ms = 8000) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const seen: any[] = [];
  const timer = setTimeout(() => void reader.cancel(), ms);
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error(`no such event; got ${JSON.stringify(seen)}`);
      buffer += decoder.decode(value, { stream: true });
      for (let cut = buffer.indexOf('\n\n'); cut >= 0; cut = buffer.indexOf('\n\n')) {
        const data = buffer.slice(0, cut).split('\n').find((l) => l.startsWith('data: '));
        buffer = buffer.slice(cut + 2);
        if (!data) continue;
        const e = JSON.parse(data.slice(6));
        seen.push(e);
        if (wanted(e)) return { event: e, seen, reader };
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

test('an empty hub: first account, a project, invitations, roles per project, token and real time', { skip }, async () => {
  // 1. Nobody administers the hub yet; the installation code protects the first account.
  const fresh = await get('/api/me').then((r) => r.json());
  assert.deepEqual([fresh.setup, fresh.setupToken, fresh.person], [true, true, null]);
  assert.equal((await post('/api/auth/setup', { name: 'Diana', email: 'diana@empresa.com', password: PASSWORD, setupToken: 'errado' })).status, 403);
  const setup = await post('/api/auth/setup', { name: 'Diana', email: 'diana@empresa.com', password: PASSWORD, setupToken: 'instalar' });
  assert.equal(setup.status, 200, await setup.clone().text());
  const diana = { cookie: cookieOf(setup) };
  assert.equal((await post('/api/auth/setup', { name: 'Outra', email: 'o@empresa.com', password: PASSWORD, setupToken: 'instalar' })).status, 409);
  const me = await get('/api/me', diana).then((r) => r.json());
  assert.deepEqual([me.person.name, me.person.isAdmin, me.person.role, me.projects.length], ['Diana', true, null, 0]);
  assert.equal((await get('/api/state', diana)).status, 403, 'no project yet');

  // 2. The administrator registers two projects in the interface.
  const loja = await post('/api/projects', { name: 'Loja online', repositories: ['acme/loja'] }, diana).then((r) => r.json());
  assert.equal(loja.slug, 'loja-online');
  assert.equal((await post('/api/projects', { name: 'X', repositories: ['invalido'] }, diana)).status, 400);
  const app = await post('/api/projects', { name: 'App interno' }, diana).then((r) => r.json());
  const inLoja = { ...diana, 'x-aigile-project': loja.slug };
  const inApp = { ...diana, 'x-aigile-project': app.slug };
  assert.equal((await get('/api/me', inApp).then((r) => r.json())).project.slug, 'app-interno');
  assert.equal((await get('/api/state', inLoja).then((r) => r.json())).name, 'Loja online');

  // 3. An account needs an invitation: the manager gets a one-time link to hand over.
  assert.equal((await post('/api/auth/register', { name: 'Eva', email: 'eva@empresa.com', password: PASSWORD })).status, 403);
  const invited = await post(`/api/projects/${loja.slug}/members`, { email: 'marta@cliente.com', role: 'client' }, diana).then((r) => r.json());
  assert.match(invited.link, /^https:\/\/hub\.exemplo\.com\/entrar\?convite=convite_/, 'links use the public address');
  const inviteToken = new URL(invited.link).searchParams.get('convite')!;
  const info = await get(`/api/invites/${inviteToken}`).then((r) => r.json());
  assert.deepEqual([info.kind, info.project, info.role, info.email, info.by], ['invite', 'Loja online', 'client', 'marta@cliente.com', 'Diana']);
  assert.equal((await post('/api/auth/register', { name: 'Marta', email: 'outra@cliente.com', password: PASSWORD, invite: inviteToken })).status, 403);
  const registered = await post('/api/auth/register', { name: 'Marta', email: 'marta@cliente.com', password: PASSWORD, invite: inviteToken });
  assert.equal(registered.status, 200, await registered.clone().text());
  const marta = { cookie: cookieOf(registered) };
  assert.equal((await get(`/api/invites/${inviteToken}`)).status, 410, 'the link works once');
  const martaMe = await get('/api/me', marta).then((r) => r.json());
  assert.deepEqual([martaMe.person.role, martaMe.projects.map((p: any) => p.slug)], ['client', ['loja-online']]);

  // 4. Each project is closed to whoever is not in it, and the client stays in the client channel.
  assert.equal((await get('/api/state', marta)).status, 403);
  assert.equal((await get('/api/client', marta)).status, 200);
  assert.equal((await get('/api/state', { ...marta, 'x-aigile-project': app.slug })).status, 403);
  assert.equal((await get(`/api/projects/${app.slug}`, marta)).status, 404);
  assert.equal((await get(`/api/projects/${loja.slug}`, marta)).status, 403);
  assert.equal((await post('/api/projects', { name: 'Da Marta' }, marta)).status, 403);
  assert.equal((await get('/api/admin/people', marta)).status, 403);

  // 5. An account that already exists enters another project at once, here as part of the team.
  const added = await post(`/api/projects/${app.slug}/members`, { email: 'marta@cliente.com', role: 'team', function: 'Construtor' }, diana).then((r) => r.json());
  assert.equal(added.added, 'Marta');
  assert.equal((await get('/api/state', { ...marta, 'x-aigile-project': app.slug })).status, 200);

  // 6. Diana's assistant, on her machine, with a token of the project; the interface hears it.
  const token = (await post('/api/tokens', { label: 'Claude Code' }, inLoja).then((r) => r.json())).token as string;
  const stream = await get(`/api/stream?project=${loja.slug}`, diana);
  assert.match(stream.headers.get('content-type') ?? '', /text\/event-stream/);
  const otherStream = await get(`/api/stream?project=${app.slug}`, diana);
  const hello = await nextEvent(otherStream, (e) => e.type === 'hello');
  const listening = nextEvent(stream, (e) => e.type === 'changed');
  await new Promise((r) => setTimeout(r, 300));
  const created = await rpc(token, 'create_intent', { title: 'Cancelar pedido', requested_by: 'Marta', problem: 'Clientes pedem cancelamento por e-mail.', examples: EXAMPLES });
  assert.match(created.result.content[0].text, /I-001/);
  const { event, reader } = await listening;
  assert.deepEqual([event.by, event.via, event.action, event.intents], ['Diana', 'mcp', 'create_intent', ['I-001']]);
  await reader.cancel();
  // The other project heard nothing, and has nothing.
  const silent = await Promise.race([hello.reader.read().then(() => 'event'), new Promise((r) => setTimeout(() => r('silence'), 700))]);
  assert.equal(silent, 'silence');
  await hello.reader.cancel();
  assert.equal((await get('/api/state', inApp).then((r) => r.json())).intents.length, 0);
  assert.equal((await get('/api/state', inLoja).then((r) => r.json())).intents.length, 1);
  assert.match((await rpc(token, 'status')).result.content[0].text, /I-001/);

  // 7. Out of the project, the token stops; the last manager cannot be removed.
  const members = (await get(`/api/projects/${loja.slug}`, diana).then((r) => r.json())).members;
  const dianaId = members.find((m: any) => m.name === 'Diana').id;
  assert.equal((await post(`/api/projects/${loja.slug}/members/${dianaId}`, { active: false }, diana, 'PATCH')).status, 409);
  const martaId = members.find((m: any) => m.name === 'Marta').id;
  const martaToken = (await post('/api/tokens', { label: 'cliente' }, { ...marta, 'x-aigile-project': loja.slug }).then((r) => r.json())).token as string;
  assert.equal((await rpc(martaToken, 'my_panel')).result.isError ?? false, false);
  assert.equal((await post(`/api/projects/${loja.slug}/members/${martaId}`, { active: false }, diana, 'PATCH')).status, 200);
  assert.equal((await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, { Authorization: `Bearer ${martaToken}` })).status, 401);

  // 8. Passwords: wrong one refused; a forgotten one is replaced through the administrator's link.
  assert.equal((await post('/api/auth/login', { email: 'marta@cliente.com', password: 'senha errada aqui' })).status, 401);
  assert.equal((await post('/api/auth/login', { email: 'marta@cliente.com', password: PASSWORD })).status, 200);
  const people = await get('/api/admin/people', diana).then((r) => r.json());
  const reset = await post(`/api/admin/people/${people.find((p: any) => p.name === 'Marta').id}/reset`, {}, diana).then((r) => r.json());
  const resetToken = new URL(reset.link).searchParams.get('redefinir')!;
  assert.equal((await get(`/api/invites/${resetToken}`).then((r) => r.json())).kind, 'reset');
  assert.equal((await post('/api/auth/reset', { token: resetToken, password: 'outra senha comprida' })).status, 200);
  assert.equal((await get('/api/me', marta).then((r) => r.json())).person, null, 'the old session ended');
  assert.equal((await post('/api/auth/login', { email: 'marta@cliente.com', password: PASSWORD })).status, 401);

  // 9. The project's webhook, with the project's own secret, links code to the intent.
  const settings = await get(`/api/projects/${loja.slug}`, diana).then((r) => r.json());
  assert.equal(settings.webhook.url, 'https://hub.exemplo.com/api/github/webhook/loja-online');
  const body = JSON.stringify({ action: 'opened', repository: { full_name: 'acme/loja' }, pull_request: { number: 3, title: 'I-001 cancelar pedido', head: { ref: 'i-001', sha: 'abc' }, state: 'open', html_url: 'https://github.com/acme/loja/pull/3', user: { login: 'diana' } } });
  const hook = (secret: string, path = `/api/github/webhook/${loja.slug}`, id = 'acc-1') => fetch(`${BASE}${path}`, { method: 'POST', headers: { ...json, 'X-GitHub-Event': 'pull_request', 'X-GitHub-Delivery': id, 'X-Hub-Signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` }, body });
  assert.equal((await hook('errado')).status, 401);
  assert.equal((await hook(settings.webhook.secret, '/api/github/webhook')).status, 503, 'no hub-wide secret configured');
  assert.deepEqual(await hook(settings.webhook.secret).then((r) => r.json()), { status: 'stored', links: 1 });
  const detail = await get('/api/intents/I-001', inLoja).then((r) => r.json());
  assert.ok(detail.links.some((l: any) => l.kind === 'pr' && l.ref === '3'));

  // 10. The audit of a project holds its calls and its people's sign-ins, not the other project's.
  const audit = await get('/api/audit?limit=500', inLoja).then((r) => r.json());
  assert.ok(audit.some((a: any) => a.action === 'tool:create_intent' && a.via === 'mcp'));
  assert.ok(audit.some((a: any) => a.action === 'login:password' && a.person === 'Diana'));
  assert.ok(audit.some((a: any) => a.via === 'webhook' && !a.ok));
  assert.ok(audit.every((a: any) => !/(aigile|convite|senha|sess)_[\w-]{20,}/.test(JSON.stringify(a))), 'no token or link in the audit');
  const auditApp = await get('/api/audit?limit=500', inApp).then((r) => r.json());
  assert.equal(auditApp.some((a: any) => a.action === 'tool:create_intent'), false);
});
