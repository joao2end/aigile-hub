// End to end, against the built server (pnpm build first): sign-in, AI token, MCP, roles,
// origin check, webhook and audit, on a fresh embedded database with the demo week.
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
const PORT = 3197;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'test-webhook-secret';
let server: ChildProcess;
let dir: string;

before(async () => {
  if (!existsSync(entry)) return;
  dir = mkdtempSync(join(tmpdir(), 'aigile-hub-e2e-'));
  server = spawn(process.execPath, [entry], {
    cwd: root,
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', NITRO_PORT: String(PORT), NITRO_HOST: '127.0.0.1',
      AIGILE_PGLITE_DIR: join(dir, 'db'), AIGILE_SEED: '../kit/hub/demo/seed', AIGILE_NOW: '2026-12-08T09:00:00Z',
      AIGILE_DEV_LOGIN: '1', AIGILE_CONFIG: 'hub.demo.json', GITHUB_WEBHOOK_SECRET: SECRET, DATABASE_URL: '',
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

async function login(name: string) {
  const r = await fetch(`${BASE}/api/auth/dev`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
  assert.equal(r.status, 200, await r.text());
  return r.headers.get('set-cookie')!.split(';')[0]!;
}
const rpc = (token: string | undefined, body: unknown, path = '/mcp') => fetch(`${BASE}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
});

test('sign-in, AI token and MCP: the whole hub per role, with the kit rules', { skip }, async () => {
  const cookie = await login('Aline');
  const me = await fetch(`${BASE}/api/me`, { headers: { cookie } }).then((r) => r.json());
  assert.equal(me.person.name, 'Aline');

  const created = await fetch(`${BASE}/api/tokens`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'teste' }) }).then((r) => r.json());
  const token = created.token as string;

  assert.equal((await rpc(undefined, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401);
  const init = await rpc(token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }).then((r) => r.json());
  assert.equal(init.result.serverInfo.name, 'aigile');
  const list = await rpc(token, { jsonrpc: '2.0', id: 2, method: 'tools/list' }).then((r) => r.json());
  assert.equal(list.result.tools.length, 38);
  const prompts = await rpc(token, { jsonrpc: '2.0', id: 3, method: 'prompts/list' }).then((r) => r.json());
  assert.ok(prompts.result.prompts.some((p: any) => p.name === 'aigile-checkin'));

  const status = await rpc(token, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'status', arguments: {} } }).then((r) => r.json());
  assert.match(status.result.content[0].text, /I-00\d/);
  const other = await rpc(token, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'checkin', arguments: { person: 'Pedro', did: 'a', next: 'b' } } }).then((r) => r.json());
  assert.equal(other.result.isError, true);
  const batch = await rpc(token, [{ jsonrpc: '2.0', id: 6, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }]).then((r) => r.json());
  assert.equal(batch.length, 1);

  assert.equal((await rpc(token, { jsonrpc: '2.0', id: 7, method: 'tools/list' }, '/mcp/client')).status, 403);
  const evil = await fetch(`${BASE}/mcp`, { method: 'POST', headers: { Origin: 'https://evil.example', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' });
  assert.equal(evil.status, 403);

  const revoked = await fetch(`${BASE}/api/tokens/${created.id}`, { method: 'DELETE', headers: { cookie } });
  assert.equal(revoked.status, 200);
  assert.equal((await rpc(token, { jsonrpc: '2.0', id: 8, method: 'ping' })).status, 401);
});

test('a client sees only the client channel', { skip }, async () => {
  const cookie = await login('Jorge');
  assert.equal((await fetch(`${BASE}/api/state`, { headers: { cookie } })).status, 403);
  const view = await fetch(`${BASE}/api/client`, { headers: { cookie } }).then((r) => r.json());
  assert.ok(view.intents.length > 0);
  assert.equal(view.intents.some((i: any) => 'owner' in i), false, 'no internal fields');
  const call = await fetch(`${BASE}/api/call`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: 'reorder_queue', args: { ids: ['I-008'] } }) }).then((r) => r.json());
  assert.equal(call.ok, false, 'a client cannot reorder the queue');
});

test('GitHub webhook: signature checked, delivery stored once, link visible, everything audited', { skip }, async () => {
  const body = JSON.stringify({ action: 'opened', repository: { full_name: 'exemplo/app-tarefas' }, pull_request: { number: 9, title: 'I-008 corrige ESC', head: { ref: 'i-008', sha: 'abc' }, state: 'open', html_url: 'https://github.com/exemplo/app-tarefas/pull/9', user: { login: 'eduardo' } }, sender: { login: 'eduardo' } });
  const cookie = await login('Aline');
  // Each project has its own webhook address and secret, shown to whoever manages it.
  const projectSlug = (await fetch(`${BASE}/api/me`, { headers: { cookie } }).then((r) => r.json())).project.slug;
  const settings = await fetch(`${BASE}/api/projects/${projectSlug}`, { headers: { cookie } }).then((r) => r.json());
  assert.equal(new URL(settings.webhook.url).pathname, `/api/github/webhook/${projectSlug}`);
  const sig = `sha256=${createHmac('sha256', settings.webhook.secret).update(body).digest('hex')}`;
  const hubWide = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
  const send = (s: string, id = 'e2e-1') => fetch(`${BASE}${new URL(settings.webhook.url).pathname}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'pull_request', 'X-GitHub-Delivery': id, 'X-Hub-Signature-256': s }, body });
  assert.equal((await send('sha256=00')).status, 401);
  assert.equal((await send(hubWide)).status, 401, 'the hub-wide secret does not open a project address');
  assert.deepEqual(await send(sig).then((r) => r.json()), { status: 'stored', links: 1 });
  assert.equal((await send(sig).then((r) => r.json())).status, 'duplicate');
  // The address without a project still works, with GITHUB_WEBHOOK_SECRET.
  const wide = await fetch(`${BASE}/api/github/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'ping', 'X-GitHub-Delivery': 'e2e-ping', 'X-Hub-Signature-256': hubWide }, body });
  assert.equal((await wide.json()).status, 'ignored');

  const detail = await fetch(`${BASE}/api/intents/I-008`, { headers: { cookie } }).then((r) => r.json());
  assert.ok(detail.links.some((l: any) => l.kind === 'pr' && l.ref === '9'));
  const audit = await fetch(`${BASE}/api/audit?limit=500`, { headers: { cookie } }).then((r) => r.json());
  assert.ok(audit.some((a: any) => a.via === 'webhook' && !a.ok), 'the bad signature is audited');
  assert.ok(audit.some((a: any) => a.via === 'mcp' && a.action === 'tool:checkin' && !a.ok), 'the refused call is audited');
  // Only the token's short prefix (to tell tokens apart) may appear, never a whole token.
  assert.ok(audit.every((a: any) => !/aigile_[\w-]{20,}/.test(JSON.stringify(a))), 'no token in the audit');
});
