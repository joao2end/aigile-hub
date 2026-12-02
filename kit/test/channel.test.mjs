import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { issueToken, loadConfig } from '../hub/lib/config.mjs';
import { createHttpServer } from '../hub/lib/http.mjs';
import { createHandler } from '../hub/lib/rpc.mjs';
import { Store } from '../hub/lib/store.mjs';
import { clientTools } from '../hub/lib/tools-client.mjs';
import { memoryTools } from '../hub/lib/tools-memory.mjs';
import { ritualTools } from '../hub/lib/tools-rituals.mjs';
import { workTools } from '../hub/lib/tools-work.mjs';
import { handlerFor } from '../hub/server.mjs';

const EXAMPLES = [
  'Dado um pedido pago de R$ 80,50, quando o cliente cancela em até 7 dias, então recebe R$ 80,50 de volta',
  'Dado um pedido já enviado, quando o cliente tenta cancelar, então vê a mensagem "pedido já enviado"',
];
const PEOPLE = [
  { name: 'Aline', role: 'team' }, { name: 'Bianca', role: 'team' }, { name: 'Rafael', role: 'team' },
  { name: 'Marta', role: 'client' }, { name: 'José', role: 'client' },
];

function hub() {
  const dir = mkdtempSync(join(tmpdir(), 'aigile-channel-'));
  const clock = { now: new Date('2026-11-23T09:00:00Z') };
  const store = new Store(dir, () => new Date(clock.now));
  const ctx = { store, config: { name: 'Loja', repositories: [], people: PEOPLE } };
  const all = [...workTools(store, ctx), ...memoryTools(store, ctx), ...ritualTools(store, ctx), ...clientTools(store, ctx)];
  const tools = Object.fromEntries(all.map((t) => [t.name, t.handler]));
  return { dir, store, ctx, tools, day: (iso) => { clock.now = new Date(iso); } };
}

test('client channel: the client answers, confirms, accepts and asks without a meeting', () => {
  const { store, tools, day } = hub();

  tools.create_intent({ title: 'Cancelar pedido', requested_by: 'Marta', problem: 'Clientes pedem reembolso por telefone.', examples: EXAMPLES, by: 'Aline' });
  tools.open_question({ question: 'O prazo de 7 dias conta da compra ou da entrega?', to: 'cliente', asked_by: 'Aline', options: ['da compra', 'da entrega'], intent: 'I-001' });
  tools.record_decision({ title: 'Banco de dados', decision: 'Postgres', why: 'o time já conhece', decided_by: 'Rafael' });

  // The client sees what waits for them, in business words, and nothing of the team's history.
  let panel = tools.my_panel({ by: 'Marta' });
  assert.match(panel, /Dúvidas do time para você \(1\)/);
  assert.match(panel, /Pedidos para confirmar \(1\)/);
  assert.match(panel, /I-001 Cancelar pedido · em preparação/);
  assert.match(tools.search_my_history({ query: 'postgres banco', by: 'Marta' }), /Não há registro/);
  assert.throws(() => tools.my_panel({ by: 'Rafael' }), /não está cadastrado como cliente/);

  // Answer and confirmation arrive through the channel; the Intent Owner still moves the item.
  const question = store.openQuestions()[0].id;
  assert.match(tools.answer({ question_id: question, answer: 'Da entrega', by: 'Marta' }), /Aline recebe a resposta/);
  assert.throws(() => tools.confirm_request({ id: 'I-001', ok: false, by: 'Marta' }), /o que está errado/);
  tools.confirm_request({ id: 'I-001', ok: false, correction: 'falta o caso do pagamento em boleto', by: 'Marta' });
  assert.match(tools.status({}), /I-001 Cancelar pedido · pedido por Marta · Marta pediu correção em 2026-11-23: falta o caso do pagamento em boleto/);
  assert.match(store.intent('I-001').sections['Correções do cliente'], /boleto/);
  tools.confirm_request({ id: 'I-001', ok: true, by: 'Marta' });
  assert.equal(store.intent('I-001').status, 'draft');
  assert.match(tools.status({}), /confirmada por Marta em 2026-11-23/);
  assert.match(tools.my_panel({ by: 'Marta' }), /Pedidos para confirmar \(0\)[\s\S]*I-001 Cancelar pedido · exemplos confirmados/);
  assert.match(tools.confirm_request({ id: 'I-001', ok: true, by: 'Marta' }), /já estava confirmado.*Nada a registrar/);
  assert.equal(store.clientConfirmations().size, 1);
  assert.equal(store.events({ type: 'client_confirmation' }).length, 2);

  // A confirmation counts only for the examples the client saw: changing them asks again.
  tools.update_intent({ id: 'I-001', examples: [...EXAMPLES, 'Dado um pedido pago no boleto, quando o cliente cancela, então recebe o valor por Pix'], by: 'Aline' });
  assert.match(tools.status({}), /Marta confirmou em 2026-11-23, mas os exemplos mudaram depois: pedir nova confirmação/);
  assert.match(tools.my_panel({ by: 'Marta' }), /Pedidos para confirmar \(1\)[\s\S]*mas os exemplos mudaram depois disso/);
  assert.match(tools.client_brief({}), /Intenções a confirmar \(1\)/);
  tools.confirm_request({ id: 'I-001', ok: true, by: 'Marta' });
  assert.match(tools.my_panel({ by: 'Marta' }), /Pedidos para confirmar \(0\)/);
  assert.match(tools.checkin({ person: 'Aline', did: 'intenção', next: 'fila', blockers: [] }), /Respostas às suas dúvidas[\s\S]*Da entrega[\s\S]*Chegou pelo canal do cliente[\s\S]*Marta confirmou os exemplos de I-001/);
  tools.set_status({ id: 'I-001', status: 'ready', by: 'Aline' });
  assert.match(tools.my_panel({ by: 'Marta' }), /I-001 Cancelar pedido · confirmado, esperando entrar na ordem da fila/);
  tools.reorder_queue({ ids: ['I-001'], by: 'Aline' });
  assert.match(tools.my_panel({ by: 'Marta' }), /na fila, posição 1/);

  // Delivery: nothing to accept before the team's approval; only who asked accepts.
  day('2026-11-24T09:00:00Z');
  tools.set_status({ id: 'I-001', status: 'building', by: 'Bianca' });
  tools.set_status({ id: 'I-001', status: 'verifying', by: 'Bianca', evidence: '2 testes passaram.', demo: 'https://teste.loja.example/pedidos, botão Cancelar' });
  assert.throws(() => tools.accept_delivery({ id: 'I-001', by: 'Marta' }), /falta a aprovação/);
  assert.match(tools.approve({ id: 'I-001', approver: 'Rafael' }), /Falta o aceite de Marta, pelo canal do cliente/);
  panel = tools.my_panel({ by: 'Marta' });
  assert.match(panel, /Entregas para ver e aceitar \(1\)/);
  assert.match(panel, /Como ver: https:\/\/teste\.loja\.example\/pedidos/);
  assert.throws(() => tools.accept_delivery({ id: 'I-001', by: 'José' }), /foi pedido por Marta; quem aceita é quem pediu/);
  assert.match(tools.accept_delivery({ id: 'I-001', by: 'Marta' }), /verifying → accepted/);
  assert.equal(store.intent('I-001').accepted, '2026-11-24');

  // A refusal sends the item back with the client's words.
  tools.create_intent({ title: 'Relatório de vendas', requested_by: 'Marta', problem: 'Fechamento mensal manual.', examples: EXAMPLES, by: 'Aline' });
  tools.set_status({ id: 'I-002', status: 'ready', by: 'Aline' });
  tools.set_status({ id: 'I-002', status: 'building', by: 'Rafael' });
  assert.throws(() => tools.reject_delivery({ id: 'I-002', reason: 'x', by: 'Marta' }), /ainda não foi entregue para aceite/);
  tools.set_status({ id: 'I-002', status: 'verifying', by: 'Rafael', evidence: '2 testes passaram.' });
  tools.approve({ id: 'I-002', approver: 'Bianca' });
  tools.reject_delivery({ id: 'I-002', reason: 'o total deve ser por loja', by: 'Marta' });
  assert.deepEqual([store.intent('I-002').status, Number(store.intent('I-002').reopened)], ['ready', 1]);

  // New requests enter as drafts, unordered; the client cannot make them ready.
  assert.match(tools.new_request({ title: 'Exportar para planilha', problem: 'O financeiro copia os dados à mão.', by: 'Marta' }), /Pedido registrado como I-003/);
  tools.new_request({ title: 'Total errado no relatório', problem: 'Mostrou R$ 10 a menos.', kind: 'problem', about: 'I-002', by: 'Marta' });
  assert.deepEqual(store.queue().unordered, ['I-002', 'I-003', 'I-004']);
  assert.equal(store.intent('I-004').title, 'Problema: Total errado no relatório');
  assert.throws(() => tools.set_status({ id: 'I-003', status: 'ready', by: 'Aline' }), /pelo menos dois exemplos/);

  // The Conversation starts from what the channel already settled.
  const brief = tools.client_brief({});
  assert.match(brief, /Já resolvido pelo canal do cliente desde a última Conversa \(8\)/);
  assert.match(brief, /Marta aceitou I-001/);
  assert.match(brief, /Marta recusou I-002: o total deve ser por loja/);
  assert.match(tools.search_my_history({ query: 'prazo entrega', by: 'Marta' }), /resposta de Marta: Da entrega/);
  assert.match(tools.timeline({ intent: 'I-002' }), /cliente recusou I-002: o total deve ser por loja/);
});

test('identity: an identified caller acts only in their own name', async () => {
  const { store, ctx } = hub();
  const call = async (person, kind, name, args) => {
    const out = await handlerFor(ctx, kind, person)({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    return out.result;
  };
  const aline = PEOPLE[0];
  const bianca = PEOPLE[1];

  // The acting person comes from the identity, even when the argument is left out.
  let r = await call(aline, 'work', 'create_intent', { title: 'Login', requested_by: 'Marta', problem: 'p', examples: EXAMPLES });
  assert.match(r.content[0].text, /Criada I-001/);
  await call(aline, 'work', 'set_status', { id: 'I-001', status: 'ready' });
  await call(bianca, 'work', 'set_status', { id: 'I-001', status: 'building' });
  assert.equal(store.intent('I-001').owner, 'Bianca');
  await call(bianca, 'work', 'set_status', { id: 'I-001', status: 'verifying', evidence: 'ok' });

  // Bianca cannot approve her own work by typing someone else's name.
  r = await call(bianca, 'work', 'approve', { id: 'I-001', approver: 'Rafael' });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /identificado como Bianca e não pode registrar em nome de Rafael/);
  r = await call(bianca, 'work', 'approve', { id: 'I-001' });
  assert.match(r.content[0].text, /não aprova o próprio trabalho/);

  // What is recorded for someone else says who typed it.
  await call(aline, 'memory', 'record_decision', { title: 'Prazo', decision: '7 dias', why: 'pedido', decided_by: 'Marta' });
  const decision = store.events({ type: 'decision' }).at(-1);
  assert.deepEqual([decision.by, decision.recorded_by], ['Marta', 'Aline']);

  // Without an identity (stdio on one machine) the name comes from the argument, as before.
  const anonymous = createHandler({ name: 'x', version: '0', tools: workTools(store, ctx) });
  r = (await anonymous({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'approve', arguments: { id: 'I-001', approver: 'Rafael' } } })).result;
  assert.match(r.content[0].text, /aprovada por Rafael/);
});

test('http: each token reaches only the servers of its role', async () => {
  const { ctx, dir } = hub();
  const configPath = join(dir, 'hub.config.json');
  writeFileSync(configPath, JSON.stringify(ctx.config));
  const teamToken = issueToken(configPath, 'Aline');
  const clientToken = issueToken(configPath, 'marta');
  assert.doesNotMatch(readFileSync(configPath, 'utf8'), new RegExp(teamToken));
  ctx.config = loadConfig(configPath);

  const server = createHttpServer({ config: ctx.config, handlerFor: (kind, person) => handlerFor(ctx, kind, person) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, token, body, headers = {}) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body),
  });
  const callTool = (name, args) => ({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } });
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await post('/mcp/work', undefined, {})).status, 401);
    assert.equal((await post('/mcp/work', 'aigile_wrong', {})).status, 401);
    assert.equal((await post('/mcp/work', clientToken, {})).status, 403);
    assert.equal((await post('/mcp/client', teamToken, {})).status, 403);
    assert.equal((await post('/mcp/nope', teamToken, {})).status, 403);
    assert.equal((await post('/mcp/work', teamToken, {}, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await fetch(`${base}/mcp/work`, { headers: { Authorization: `Bearer ${teamToken}` } })).status, 405);

    const init = await post('/mcp/client', clientToken, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
    assert.equal(init.status, 200);
    assert.equal((await init.json()).result.serverInfo.name, 'aigile-client');
    assert.equal((await post('/mcp/client', clientToken, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);

    const created = await (await post('/mcp/work', teamToken, callTool('create_intent', { title: 'Login', requested_by: 'Marta', problem: 'p', examples: EXAMPLES }))).json();
    assert.match(created.result.content[0].text, /Criada I-001/);
    const panel = await (await post('/mcp/client', clientToken, callTool('my_panel', {}))).json();
    assert.match(panel.result.content[0].text, /# Painel de Marta/);
    assert.match(panel.result.content[0].text, /I-001 Login · em preparação/);
    const forged = await (await post('/mcp/client', clientToken, callTool('my_panel', { by: 'José' }))).json();
    assert.equal(forged.result.isError, true);
    const bad = await post('/mcp/work', teamToken, undefined);
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});
