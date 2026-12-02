// An open hub, against the built server (pnpm build first): anyone creates an account and their own
// projects, up to the limit, and the public page is the home for visitors with no session.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const entry = join(root, '.output/server/index.mjs');
const PORT = 3196;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'uma senha comprida';
let server: ChildProcess;
let dir: string;

before(async () => {
  if (!existsSync(entry)) return;
  dir = mkdtempSync(join(tmpdir(), 'aigile-hub-open-'));
  const { AIGILE_SEED: _s, AIGILE_DEV_LOGIN: _d, AIGILE_DEMO_LOGIN: _m, AIGILE_NOW: _n, ...env } = process.env;
  server = spawn(process.execPath, [entry], {
    cwd: root,
    env: {
      ...env, PORT: String(PORT), HOST: '127.0.0.1', NITRO_PORT: String(PORT), NITRO_HOST: '127.0.0.1',
      AIGILE_PGLITE_DIR: join(dir, 'db'), AIGILE_CONFIG: join(dir, 'no-config.json'), AIGILE_SETUP_TOKEN: 'instalar',
      AIGILE_SIGNUP: 'open', AIGILE_PROJECT_CREATION: 'anyone', AIGILE_PROJECTS_PER_ACCOUNT: '1', DATABASE_URL: '',
      // Personal Anthropic keys, without asking Anthropic (the test has no network).
      AIGILE_SECRET_KEY: 'uma chave mestra comprida o bastante para o teste', AIGILE_SKIP_KEY_CHECK: '1', ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '',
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
const post = (path: string, body: unknown, cookie = '') => fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = (r: Response) => r.headers.getSetCookie().find((c) => c.startsWith('aigile_session='))!.split(';')[0]!;

test('an open hub: the home is the public page, anyone signs up and creates their own projects up to the limit', { skip }, async () => {
  const home = await fetch(`${BASE}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /<title>Hub Aigile/);
  assert.match(await (await fetch(`${BASE}/guia`)).text(), /<title>Hub Aigile/);
  // A stale cookie (an old session, another database) is no session: still the public page.
  assert.match(await (await fetch(`${BASE}/`, { headers: { cookie: 'aigile_session=velho' } })).text(), /<title>Hub Aigile —/);

  // An open hub does not ask visitors for the server's administrator; that account is made on request.
  assert.equal((await (await fetch(`${BASE}/api/me`)).json()).setup, 'on-request');
  const admin = await post('/api/auth/setup', { name: 'Diana', email: 'diana@empresa.com', password: PASSWORD, setupToken: 'instalar' });
  assert.equal(admin.status, 200, await admin.clone().text());

  const joined = await post('/api/auth/register', { name: 'Caio', email: 'caio@outra.com', password: PASSWORD });
  assert.equal(joined.status, 200, await joined.clone().text());
  const caio = cookieOf(joined);

  // A signed-in person opening / gets the app, not the public page.
  assert.doesNotMatch(await (await fetch(`${BASE}/`, { headers: { cookie: caio } })).text(), /<title>Hub Aigile —/);

  const list = await (await fetch(`${BASE}/api/projects`, { headers: { cookie: caio } })).json();
  assert.deepEqual([list.canCreate, list.projects.length], [true, 0]);
  const created = await post('/api/projects', { name: 'Loja do Caio', repositories: [] }, caio);
  assert.equal(created.status, 200, await created.clone().text());
  const mine = await (await fetch(`${BASE}/api/projects`, { headers: { cookie: caio } })).json();
  assert.deepEqual(mine.projects.map((p: any) => [p.name, p.manager]), [['Loja do Caio', true]]);

  const second = await post('/api/projects', { name: 'Outro projeto', repositories: [] }, caio);
  assert.equal(second.status, 403);

  // The chat: no model on the server, so the person brings their own key, which never comes back.
  const projectHeader = { cookie: caio, 'x-aigile-project': mine.projects[0].slug };
  const providersOf = async () => (await (await fetch(`${BASE}/api/agent/providers`, { headers: projectHeader })).json()) as { id: string; unavailable: string | null }[];
  assert.match((await providersOf()).find((p) => p.id === 'anthropic-own')!.unavailable ?? '', /Informe a sua chave/);
  const put = (key: string) => fetch(`${BASE}/api/account/anthropic-key`, { method: 'PUT', headers: { 'Content-Type': 'application/json', cookie: caio }, body: JSON.stringify({ key }) });
  assert.equal((await put('não é chave')).status, 400);
  const KEY = 'sk-ant-api03-' + 'x'.repeat(40) + 'ABCD';
  const saved = await put(KEY);
  assert.equal(saved.status, 200, await saved.clone().text());
  const info = await (await fetch(`${BASE}/api/account/anthropic-key`, { headers: { cookie: caio } })).text();
  assert.ok(!info.includes(KEY) && info.includes('sk-ant-…ABCD'));
  assert.equal((await providersOf()).find((p) => p.id === 'anthropic-own')!.unavailable, null);
  assert.equal((await fetch(`${BASE}/api/account/anthropic-key`, { method: 'DELETE', headers: { cookie: caio } })).status, 200);
  assert.match((await providersOf()).find((p) => p.id === 'anthropic-own')!.unavailable ?? '', /Informe a sua chave/);

  // The project's own keys: set by whoever administers it, used by everyone in it, never sent back.
  const slug = mine.projects[0].slug;
  const integration = (body: unknown, cookie = caio) => fetch(`${BASE}/api/projects/${slug}/integrations`, { method: 'PUT', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  assert.match((await providersOf()).find((p) => p.id === 'anthropic-project')!.unavailable ?? '', /administra o projeto/);
  assert.equal((await integration({ name: 'anthropic_api_key', value: 'qualquer coisa' })).status, 400);
  assert.equal((await integration({ name: 'outra', value: KEY })).status, 400);
  assert.equal((await integration({ name: 'anthropic_api_key', value: KEY })).status, 200);
  const GH = 'github_pat_' + 'Z'.repeat(40) + '9876';
  assert.equal((await integration({ name: 'github_token', value: GH })).status, 200);
  const listed = await (await fetch(`${BASE}/api/projects/${slug}/integrations`, { headers: { cookie: caio } })).text();
  assert.ok(!listed.includes(KEY) && !listed.includes(GH) && listed.includes('sk-ant-…ABCD') && listed.includes('github_pat_…9876'));
  assert.equal((await providersOf()).find((p) => p.id === 'anthropic-project')!.unavailable, null);
  // Server-wide providers the server did not turn on are not offered at all.
  assert.ok(!(await providersOf()).some((p) => p.id === 'anthropic' || p.id === 'openai' || p.id === 'claude-code'));

  // Another account, in its own project, reaches nothing of Caio's: not the keys, not the project.
  const bia = cookieOf(await post('/api/auth/register', { name: 'Bia', email: 'bia@terceira.com', password: PASSWORD }));
  assert.equal((await post('/api/projects', { name: 'Projeto da Bia', repositories: [] }, bia)).status, 200);
  assert.equal((await fetch(`${BASE}/api/projects/${slug}/integrations`, { headers: { cookie: bia } })).status, 404);
  assert.equal((await integration({ name: 'anthropic_api_key', value: null }, bia)).status, 404);
  assert.equal((await fetch(`${BASE}/api/state`, { headers: { cookie: bia, 'x-aigile-project': slug } })).status, 403);
  const biaProject = (await (await fetch(`${BASE}/api/projects`, { headers: { cookie: bia } })).json()).projects;
  assert.deepEqual(biaProject.map((p: any) => p.name), ['Projeto da Bia']);

  assert.equal((await integration({ name: 'anthropic_api_key', value: null })).status, 200);
  assert.match((await providersOf()).find((p) => p.id === 'anthropic-project')!.unavailable ?? '', /administra o projeto/);

  // The creator does not administer the hub: the list of accounts stays with the administrator.
  assert.equal((await fetch(`${BASE}/api/admin/people`, { headers: { cookie: caio } })).status, 403);
});
