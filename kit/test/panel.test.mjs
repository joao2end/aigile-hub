// The study panel served by `node server.mjs demo` (hub/lib/panel.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serverScript = fileURLToPath(new URL('../hub/server.mjs', import.meta.url));
const port = 18788 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;

async function startDemo() {
  const child = spawn(process.execPath, [serverScript, 'demo', '--port', String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (d) => { if (/Demonstração/.test(String(d))) resolve(); });
    child.on('exit', (code) => reject(new Error(`demo exited ${code}`)));
  });
  return child;
}

test('panel: the demo serves the page, guards the state and moves the clock', async (t) => {
  const child = await startDemo();
  t.after(() => child.kill());

  const page = await fetch(`${base}/painel`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Painel do hub Aigile/);

  const demo = await (await fetch(`${base}/painel/demo`)).json();
  const team = demo.people.find((p) => p.role === 'team');
  const client = demo.people.find((p) => p.role === 'client');
  assert.ok(team && client, 'the demo has team and client people');

  assert.equal((await fetch(`${base}/painel/estado`)).status, 401);
  assert.equal((await fetch(`${base}/painel/estado`, { headers: { Authorization: `Bearer ${client.token}` } })).status, 403);
  const state = await (await fetch(`${base}/painel/estado`, { headers: { Authorization: `Bearer ${team.token}` } })).json();
  assert.ok(state.intents.length > 0 && state.events.length > 0);
  assert.ok(state.intents.some((i) => i.status === 'accepted'));

  const next = await (await fetch(`${base}/painel/demo/dia`, { method: 'POST' })).json();
  assert.ok(next.today > state.today, `${next.today} > ${state.today}`);

  // The page acts through the same MCP tools, with the chosen person's token.
  const call = (who, body) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${who.token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }) }).then((r) => r.json());
  const status = await call(team, { method: 'tools/call', params: { name: 'status', arguments: {} } });
  assert.ok(!status.result.isError, status.result.content?.[0]?.text);
  const panel = await call(client, { method: 'tools/call', params: { name: 'my_panel', arguments: {} } });
  assert.ok(!panel.result.isError, panel.result.content?.[0]?.text);
});
