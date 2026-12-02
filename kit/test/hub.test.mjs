import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIntent, serializeIntent, Store } from '../hub/lib/store.mjs';
import { memoryTools } from '../hub/lib/tools-memory.mjs';
import { ritualTools } from '../hub/lib/tools-rituals.mjs';
import { workTools } from '../hub/lib/tools-work.mjs';

const serverScript = fileURLToPath(new URL('../hub/server.mjs', import.meta.url));

/** A hub in a temp folder with a clock the test moves forward. */
function hub() {
  const dir = mkdtempSync(join(tmpdir(), 'aigile-hub-'));
  const clock = { now: new Date('2026-11-23T09:00:00Z') };
  const store = new Store(dir, () => new Date(clock.now));
  const tools = Object.fromEntries([...workTools(store), ...memoryTools(store), ...ritualTools(store)].map((t) => [t.name, t.handler]));
  const day = (iso) => { clock.now = new Date(iso); };
  return { dir, store, tools, day };
}

const EXAMPLES = [
  'Dado um pedido pago de R$ 80,50, quando o cliente cancela em até 7 dias, então recebe R$ 80,50 de volta',
  'Dado um pedido já enviado, quando o cliente tenta cancelar, então vê a mensagem "pedido já enviado"',
];

test('store: an intent file survives parse and serialize', () => {
  const text = serializeIntent({ id: 'I-001', title: 'Cancelar pedido', status: 'draft', risk: 'high', created: '2026-11-23', reopened: 0, sections: { Problema: 'x', 'Exemplos de aceite': '1. a\n2. b', Recusas: '- nota' } });
  const back = parseIntent(text);
  assert.equal(back.id, 'I-001');
  assert.equal(back.sections['Exemplos de aceite'], '1. a\n2. b');
  assert.equal(back.sections.Recusas, '- nota');
  assert.equal(serializeIntent(back), text);
});

test('hub: a full loop, from request to client acceptance, with the rules enforced', async () => {
  const { dir, store, tools, day } = hub();

  // Intention: drafted, with a question for the client.
  assert.match(tools.create_intent({ title: 'Cancelar pedido', requested_by: 'Marta', problem: 'Clientes pedem reembolso por telefone.', examples: EXAMPLES, risk: 'high', by: 'Aline' }), /Criada I-001/);
  tools.open_question({ question: 'O prazo de 7 dias conta da compra ou da entrega?', to: 'cliente', asked_by: 'Aline', options: ['da compra', 'da entrega'], intent: 'I-001' });
  assert.throws(() => tools.set_status({ id: 'I-001', status: 'ready', by: 'Aline' }), /dúvida\(s\) aberta\(s\)/);
  assert.match(tools.client_brief({}), /O prazo de 7 dias conta da compra ou da entrega\? Opções: da compra \| da entrega/);

  const question = store.openQuestions()[0].id;
  tools.record_client_conversation({ by: 'Aline', answers: [{ question_id: question, answer: 'Da entrega', answered_by: 'Marta' }] });
  assert.match(tools.set_status({ id: 'I-001', status: 'ready', by: 'Aline' }), /draft → ready/);
  tools.reorder_queue({ ids: ['I-001'], by: 'Aline' });
  assert.match(readFileSync(join(dir, 'queue.md'), 'utf8'), /1\. \[I-001 Cancelar pedido\]/);

  // Construction: needs evidence before verification.
  day('2026-11-24T09:00:00Z');
  tools.set_status({ id: 'I-001', status: 'building', by: 'Bianca' });
  assert.throws(() => tools.set_status({ id: 'I-001', status: 'verifying', by: 'Bianca' }), /falta a evidência/);
  assert.throws(() => tools.update_intent({ id: 'I-001', by: 'Bianca', examples: ['mais fácil'] }), /não mudam durante a construção/);
  tools.set_status({ id: 'I-001', status: 'verifying', by: 'Bianca', evidence: 'test/cancel.test.ts: 2 testes, 2 passaram.' });

  // Finish first: nobody else starts new work while this waits for verification.
  tools.create_intent({ title: 'Relatório de vendas', requested_by: 'Marta', problem: 'Fechamento mensal manual.', examples: EXAMPLES, by: 'Aline' });
  tools.set_status({ id: 'I-002', status: 'ready', by: 'Aline' });
  assert.throws(() => tools.set_status({ id: 'I-002', status: 'building', by: 'Rafael' }), /terminar antes de começar/);
  assert.match(tools.status({ person: 'Rafael' }), /Verificar I-001 Cancelar pedido \(responsável: Bianca\)/);

  // Evidence: the owner cannot approve; the client cannot accept without approval.
  assert.throws(() => tools.approve({ id: 'I-001', approver: 'bianca' }), /não aprova o próprio trabalho/);
  assert.throws(() => tools.record_client_conversation({ by: 'Aline', accepted: ['I-001'] }), /falta a aprovação/);
  tools.approve({ id: 'I-001', approver: 'Rafael' });
  assert.match(tools.set_status({ id: 'I-002', status: 'building', by: 'Rafael' }), /ready → building/);

  // Daily check-in: Bianca learns what changed for her, with no meeting.
  day('2026-11-25T09:00:00Z');
  const checkin = tools.checkin({ person: 'Bianca', did: 'cancelamento', next: 'próximo item', blockers: [] });
  assert.match(checkin, /I-001 aprovada por Rafael/);
  tools.checkin({ person: 'Rafael', did: 'relatório', next: 'continuar', blockers: ['sem acesso à base de vendas'], help_from: 'Bianca' });
  assert.match(tools.status({}), /Rafael: sem acesso à base de vendas · precisa de Bianca/);

  // Acceptance, then a rejection on another item (in the afternoon, after the check-ins).
  day('2026-11-25T14:00:00Z');
  assert.match(tools.record_client_conversation({ by: 'Aline', accepted: ['I-001'] }), /verifying → accepted/);
  assert.equal(store.intent('I-001').accepted, '2026-11-25');
  tools.set_status({ id: 'I-002', status: 'verifying', by: 'Rafael', evidence: '2 testes passaram.' });
  tools.approve({ id: 'I-002', approver: 'Bianca' });
  tools.record_client_conversation({ by: 'Aline', rejected: [{ id: 'I-002', reason: 'o total deve ser por loja' }] });
  const rejected = store.intent('I-002');
  assert.deepEqual([rejected.status, Number(rejected.reopened), rejected.approved_by], ['ready', 1, '']);
  assert.match(rejected.sections.Recusas, /por loja/);
  // The builders were not in the meeting: they read the outcome at their next check-in.
  day('2026-11-25T18:00:00Z');
  assert.match(tools.checkin({ person: 'Rafael', did: 'relatório', next: 'corrigir', blockers: [] }), /I-002 recusada na Conversa com o cliente: Volta para a fila/);
  assert.match(tools.checkin({ person: 'Bianca', did: 'próximo item', next: 'continuar', blockers: [] }), /I-001 aceita na Conversa com o cliente/);

  // Memory: decisions and answers are found later, with their source.
  tools.record_decision({ title: 'Reembolso integral', decision: 'Sem taxa de cancelamento', why: 'pedido do cliente', decided_by: 'Aline', intent: 'I-001' });
  const found = tools.search({ query: 'prazo entrega' });
  assert.match(found, /Da entrega/);
  assert.match(found, /fonte: log\/2026-11-23-marta\.jsonl/);
  assert.match(tools.search({ query: 'criptomoeda' }), /Não há registro/);
  assert.match(tools.timeline({ intent: 'I-001' }), /Reembolso integral/);

  // Harness review.
  const review = await tools.harness_review_data({ since: '2026-11-20' });
  assert.match(review, /2026-11-23: 1 aceitos/);
  assert.match(review, /I-002 Relatório de vendas · 1x/);
  tools.record_harness_change({ change: 'Exemplo com valor por loja em todo relatório', where: 'regra de ouro', owner: 'Rui', metric: 'retrabalho abaixo de 20%', value_now: '50%', check_on: '2026-12-02', by: 'Rui' });
  assert.match(readFileSync(join(dir, 'harness.md'), 'utf8'), /\| 2026-11-25 \| Exemplo com valor por loja em todo relatório \| regra de ouro \| Rui \|/);
  assert.ok(existsSync(join(dir, 'log', '2026-11-25-rui.jsonl')));
});

test('mcp: each server answers initialize, tools/list and tools/call over stdio', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aigile-mcp-'));
  const call = (kind, messages) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverScript, kind], { env: { ...process.env, AIGILE_DIR: dir, AIGILE_NOW: '2026-11-23T09:00:00Z' } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', () => resolve(out.trim().split('\n').map((l) => JSON.parse(l))));
    for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
    child.stdin.end();
  });
  const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } };
  const ready = { jsonrpc: '2.0', method: 'notifications/initialized' };

  const expected = { work: 12, memory: 11, rituals: 7, repo: 6, client: 7, stdio: 36 }; // work carries the playbook tool; stdio is the whole hub
  for (const [kind, count] of Object.entries(expected)) {
    const [hello, listed] = await call(kind, [init, ready, { jsonrpc: '2.0', id: 2, method: 'tools/list' }]);
    assert.equal(hello.result.protocolVersion, '2025-06-18');
    assert.equal(hello.result.serverInfo.name, kind === 'stdio' ? 'aigile' : `aigile-${kind}`);
    assert.equal(listed.result.tools.length, count);
    for (const t of listed.result.tools) assert.equal(t.inputSchema.type, 'object');
  }

  const [, created, missing, unknown] = await call('work', [init, ready,
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'create_intent', arguments: { title: 'Login', requested_by: 'Marta', problem: 'p', examples: EXAMPLES, by: 'Aline' } } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_intent', arguments: {} } },
    { jsonrpc: '2.0', id: 4, method: 'nope' },
  ]);
  assert.match(created.result.content[0].text, /Criada I-001/);
  assert.equal(missing.result.isError, true);
  assert.equal(unknown.error.code, -32601);
  const [, status] = await call('work', [init, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'status', arguments: {} } }]);
  assert.match(status.result.content[0].text, /Rascunhos \(1\)/);
});
