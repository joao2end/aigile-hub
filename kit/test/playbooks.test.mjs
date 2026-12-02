import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { issueToken, loadConfig } from '../hub/lib/config.mjs';
import { createHttpServer } from '../hub/lib/http.mjs';
import { loadPlaybooks, parsePlaybook } from '../hub/lib/playbooks.mjs';
import { Store } from '../hub/lib/store.mjs';
import { handlerFor, serverFor } from '../hub/server.mjs';

const playbookDir = fileURLToPath(new URL('../hub/playbooks', import.meta.url));
const kitDir = fileURLToPath(new URL('..', import.meta.url));
const PEOPLE = [{ name: 'Aline', role: 'team' }, { name: 'Marta', role: 'client' }];
const aline = PEOPLE[0];
const marta = PEOPLE[1];

function hub() {
  const dir = mkdtempSync(join(tmpdir(), 'aigile-playbooks-'));
  const store = new Store(dir, () => new Date('2026-11-23T09:00:00Z'));
  return { dir, ctx: { store, config: { name: 'Loja', repositories: [], people: PEOPLE }, playbooks: loadPlaybooks(playbookDir) } };
}
const rpc = (method, params) => ({ jsonrpc: '2.0', id: 1, method, params });

test('playbooks: the hub serves the procedures as prompts and through a tool', async () => {
  const { ctx } = hub();
  const names = ['build', 'builder', 'checkin', 'client', 'harness', 'intent', 'meeting', 'status', 'verifier', 'verify'];
  assert.deepEqual(ctx.playbooks.map((p) => p.name), names);

  const team = handlerFor(ctx, 'all', aline);
  const hello = (await team(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } }))).result;
  assert.equal(hello.serverInfo.name, 'aigile');
  assert.deepEqual(hello.capabilities, { tools: {}, prompts: {} });
  assert.match(hello.instructions, /chame playbook/);

  const listed = (await team(rpc('prompts/list'))).result.prompts;
  assert.deepEqual(listed.map((p) => p.name), names.map((n) => `aigile-${n}`));
  assert.deepEqual(listed.find((p) => p.name === 'aigile-build').arguments, [{ name: 'input', description: 'o id da intenção', required: false }]);

  const prompt = (await team(rpc('prompts/get', { name: 'aigile-build', arguments: { input: 'I-007' } }))).result;
  assert.equal(prompt.messages[0].role, 'user');
  assert.match(prompt.messages[0].content.text, /Intenção: I-007/);
  assert.equal((await team(rpc('prompts/get', { name: 'nope' }))).error.code, -32602);

  const call = async (args) => (await team(rpc('tools/call', { name: 'playbook', arguments: args }))).result;
  assert.match((await call({})).content[0].text, /- verify: Verifica uma mudança/);
  assert.equal((await call({ name: 'build', input: 'I-007' })).content[0].text, prompt.messages[0].content.text);
  assert.match((await call({ name: '/aigile-checkin' })).content[0].text, /check-in diário/);
  assert.match((await call({ name: 'checkin' })).content[0].text, /nada informado/);
  assert.equal((await call({ name: 'nope' })).isError, true);
  assert.equal((await team({ jsonrpc: '2.0', id: 9, result: {} })), undefined); // a client's reply is not a request
});

test('playbooks: one endpoint gives each role its own tools', async () => {
  const { ctx, dir } = hub();
  const toolNames = (kind, person) => serverFor(ctx, kind, person).tools.map((t) => t.name);
  const team = toolNames('all', aline);
  assert.equal(team.length, 38);
  assert.equal(new Set(team).size, 38);
  assert.ok(team.includes('status') && team.includes('intent_code') && team.includes('playbook'));
  assert.ok(!team.includes('my_panel'));

  const client = serverFor(ctx, 'all', marta);
  assert.deepEqual(client.tools.map((t) => t.name), toolNames('client', marta));
  assert.deepEqual(client.prompts, []);
  assert.deepEqual((await handlerFor(ctx, 'all', marta)(rpc('initialize', {}))).result.capabilities, { tools: {} });
  assert.equal(serverFor(ctx, 'memory', aline).prompts.length, 0);
  assert.equal(serverFor(ctx, 'work', aline).prompts.length, 10);
  assert.equal(serverFor(ctx, 'nope', aline), undefined);

  const configPath = join(dir, 'hub.config.json');
  writeFileSync(configPath, JSON.stringify(ctx.config));
  const teamToken = issueToken(configPath, 'Aline');
  const clientToken = issueToken(configPath, 'Marta');
  ctx.config = loadConfig(configPath);
  const server = createHttpServer({ config: ctx.config, handlerFor: (kind, person) => handlerFor(ctx, kind, person) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const post = async (token, body) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })).json();
  try {
    assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${teamToken}` } })).status, 405);
    assert.equal((await post(teamToken, rpc('tools/list'))).result.tools.length, 38);
    assert.equal((await post(clientToken, rpc('tools/list'))).result.tools.length, 7);
    assert.match((await post(clientToken, rpc('tools/call', { name: 'my_panel', arguments: {} }))).result.content[0].text, /# Painel de Marta/);
    assert.equal((await post(clientToken, rpc('tools/call', { name: 'status', arguments: {} }))).error.code, -32602);
    assert.match((await post(teamToken, rpc('tools/call', { name: 'status', arguments: {} }))).result.content[0].text, /Visão do time/);
  } finally {
    server.close();
  }
});

test('playbooks: the texts name only tools that exist and no assistant product', () => {
  const { ctx } = hub();
  const tools = new Set(serverFor(ctx, 'all', aline).tools.map((t) => t.name));
  // Arguments and fields the texts mention in backticks, besides tool names.
  const fields = new Set(['override_reason', 'requested_by', 'out_of_scope', 'new_requests', 'decided_by', 'transcript_source']);
  for (const file of readdirSync(playbookDir)) {
    const text = readFileSync(join(playbookDir, file), 'utf8');
    assert.doesNotThrow(() => parsePlaybook(text), file);
    assert.doesNotMatch(text, /claude|cursor|copilot|codex|gemini|\$ARGUMENTS|servidor `aigile/i, file);
    for (const [, word] of text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) assert.ok(tools.has(word) || fields.has(word), `${file}: \`${word}\` não é ferramenta do hub`);
    for (const [, name] of text.matchAll(/roteiro `([a-z]+)`/g)) assert.ok(ctx.playbooks.some((p) => p.name === name), `${file}: roteiro ${name}`);
  }
});

test('kit: what goes into a repository and the connection files carry no secret and one address', () => {
  const claude = JSON.parse(readFileSync(join(kitDir, 'connect/claude-code/.mcp.json'), 'utf8'));
  assert.deepEqual(Object.keys(claude.mcpServers), ['aigile']);
  assert.equal(claude.mcpServers.aigile.url, '${AIGILE_HUB_URL}/mcp');
  const cursor = JSON.parse(readFileSync(join(kitDir, 'connect/cursor/.cursor/mcp.json'), 'utf8'));
  assert.equal(cursor.mcpServers.aigile.headers.Authorization, 'Bearer ${env:AIGILE_TOKEN}');
  assert.match(readFileSync(join(kitDir, 'connect/codex/config.toml'), 'utf8'), /bearer_token_env_var = "AIGILE_TOKEN"/);
  assert.doesNotMatch(readFileSync(join(kitDir, 'repo/AGENTS.md'), 'utf8'), /claude|cursor|copilot|codex|gemini/i);
});
