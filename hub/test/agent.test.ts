// The hub's chat agent against fake model servers: reads run at once, writes wait for the person,
// a refusal records nothing, and every call reaches the hub as the person, on the 'agent' channel.
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { AgentEvent } from '../server/core/agent/types.ts';
import { ALINE, testHub } from './helpers.ts';

type Reply = (body: any) => string[];

/** A server that answers each POST with the next scripted list of SSE lines, and keeps the bodies. */
async function fakeServer(replies: Reply[]) {
  const bodies: any[] = [];
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    bodies.push(body);
    const reply = replies.shift();
    if (!reply) { res.writeHead(500).end('no more replies'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const line of reply(body)) res.write(line);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, bodies, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const oa = (delta: object, finish: string | null = null) => `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const toolCall = (id: string, name: string, args: object): Reply => () => [
  oa({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: '' } }] }),
  oa({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] }),
  oa({}, 'tool_calls'), 'data: [DONE]\n\n',
];
const say = (text: string): Reply => () => [oa({ content: text.slice(0, 4) }), oa({ content: text.slice(4) }), oa({}, 'stop'), 'data: [DONE]\n\n'];

async function agent() {
  const mod = await import('../server/core/agent/conversations.ts');
  return mod;
}

test('openai-compatible: a read runs at once and the answer streams', async () => {
  const fake = await fakeServer([toolCall('c1', 'status', {}), say('Nada esperando.')]);
  process.env.AIGILE_AGENT_OPENAI_MODEL = 'fake-model';
  process.env.AIGILE_AGENT_OPENAI_BASE_URL = fake.url;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  try {
    const { hub, db } = await testHub();
    const { openConversation, runTurn } = await agent();
    const conv = await openConversation(db, hub.project.id, ALINE, undefined, 'openai');
    const events: AgentEvent[] = [];
    await runTurn(conv, hub, db, 'Como está o laço?', (e) => events.push(e));

    const call = events.find((e) => e.type === 'tool_call');
    assert.deepEqual(call && { name: call.name, needsApproval: call.needsApproval }, { name: 'status', needsApproval: false });
    assert.ok(events.some((e) => e.type === 'tool_result' && e.ok));
    assert.equal(events.filter((e) => e.type === 'text').map((e) => e.delta).join(''), 'Nada esperando.');
    assert.equal(events.at(-1)?.type, 'done');

    // The model saw the hub's tools (no actor argument) and, on the second request, the result.
    const tools = fake.bodies[0].tools.map((t: any) => t.function.name);
    assert.ok(tools.includes('record_decision'));
    const withActor = (await hub.toolsFor(ALINE)).find((t) => t.actor);
    assert.ok(withActor, 'some tool declares who acts');
    const sent = fake.bodies[0].tools.find((t: any) => t.function.name === withActor!.name);
    assert.equal(sent.function.parameters.properties[withActor!.actor!], undefined, 'the actor argument is filled by the hub, not by the model');
    assert.equal(fake.bodies[1].messages.at(-1).role, 'tool');
    assert.equal(fake.bodies[1].messages.at(-1).tool_call_id, 'c1');
  } finally {
    await fake.close();
  }
});

test('openai-compatible: a write waits for the person; refused records nothing, allowed records as them', async () => {
  const args = { title: 'Atalho ESC', decision: 'ESC só no modo de edição.', why: 'Pedido do cliente.', decided_by: 'Aline' };
  const fake = await fakeServer([toolCall('w1', 'record_decision', args), say('Ok, não registrei.'), toolCall('w2', 'record_decision', args), say('Registrado.')]);
  process.env.AIGILE_AGENT_OPENAI_MODEL = 'fake-model';
  process.env.AIGILE_AGENT_OPENAI_BASE_URL = fake.url;
  try {
    const { hub, db } = await testHub();
    const { openConversation, runTurn, decide } = await agent();
    const conv = await openConversation(db, hub.project.id, ALINE, undefined, 'openai');
    const count = async () => (await hub.call(ALINE, 'test', 'search', { query: 'Atalho ESC' })).text;
    const before = await count();

    const refused: AgentEvent[] = [];
    await runTurn(conv, hub, db, 'Registre a decisão', (e) => {
      refused.push(e);
      if (e.type === 'tool_call') {
        assert.equal(e.needsApproval, true);
        setTimeout(() => decide(ALINE, conv.id, e.id, false), 10);
      }
    });
    assert.ok(refused.some((e) => e.type === 'tool_result' && e.denied));
    assert.equal(await count(), before, 'a refused write must not reach the hub');
    assert.match(fake.bodies[1].messages.at(-1).content, /não autorizou/);

    const allowed: AgentEvent[] = [];
    await runTurn(conv, hub, db, 'Pode registrar', (e) => {
      allowed.push(e);
      if (e.type === 'tool_call') setTimeout(() => decide(ALINE, conv.id, e.id, true), 10);
    });
    const result = allowed.find((e) => e.type === 'tool_result');
    assert.ok(result && result.ok, JSON.stringify(result));
    assert.notEqual(await count(), before);
    const audit = await hub.call(ALINE, 'test', 'search', { query: 'Atalho ESC' });
    assert.match(audit.text, /Aline/);

    // Another person cannot answer someone else's pending call or use the conversation.
    await assert.rejects(() => openConversation(db, hub.project.id, { name: 'Bruno', role: 'team' }, conv.id, 'openai'));
  } finally {
    await fake.close();
  }
});

const sse = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const message = (content: string[], stop: string) => [
  sse('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }),
  ...content,
  sse('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }),
  sse('message_stop', {}),
];

test('anthropic: the tool loop runs through the hub and sends the results back', async () => {
  const fake = await fakeServer([
    () => message([
      sse('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'status', input: {} } }),
      sse('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{}' } }),
      sse('content_block_stop', { index: 0 }),
    ], 'tool_use'),
    () => message([
      sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
      sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Tudo em dia.' } }),
      sse('content_block_stop', { index: 0 }),
    ], 'end_turn'),
  ]);
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.ANTHROPIC_BASE_URL = fake.url;
  try {
    const { hub, db } = await testHub();
    const { openConversation, runTurn } = await agent();
    const conv = await openConversation(db, hub.project.id, ALINE, undefined, 'anthropic');
    const events: AgentEvent[] = [];
    await runTurn(conv, hub, db, 'Como está o laço?', (e) => events.push(e));

    assert.ok(!events.some((e) => e.type === 'error'), JSON.stringify(events.filter((e) => e.type === 'error')));
    assert.ok(events.some((e) => e.type === 'tool_result' && e.ok));
    assert.equal(events.filter((e) => e.type === 'text').map((e) => e.delta).join(''), 'Tudo em dia.');
    assert.equal(fake.bodies[0].model, 'claude-opus-5-5');
    assert.equal(fake.bodies[0].fallbacks, 'default');
    const last = fake.bodies[1].messages.at(-1);
    assert.equal(last.role, 'user');
    assert.equal(last.content[0].type, 'tool_result');
    assert.equal(last.content[0].tool_use_id, 'toolu_1');
  } finally {
    await fake.close();
    delete process.env.ANTHROPIC_BASE_URL;
  }
});

test('every turn is saved, and a conversation continues after a restart', async () => {
  const fake = await fakeServer([toolCall('c1', 'status', {}), say('Primeira resposta.'), say('Segunda resposta.')]);
  process.env.AIGILE_AGENT_OPENAI_MODEL = 'fake-model';
  process.env.AIGILE_AGENT_OPENAI_BASE_URL = fake.url;
  try {
    const { hub, db } = await testHub();
    const { openConversation, runTurn, forgetLive } = await agent();
    const { listConversations, messagesOf } = await import('../server/core/agent/store.ts');

    const conv = await openConversation(db, hub.project.id, ALINE, undefined, 'openai');
    await runTurn(conv, hub, db, 'Como está o laço?', () => {});
    const [listed] = await listConversations(db, hub.project.id, 'Aline');
    assert.equal(listed?.id, conv.id);
    assert.equal(listed?.title, 'Como está o laço?');
    let saved = await messagesOf(db, conv.id);
    assert.deepEqual(saved.map((m) => m.role), ['user', 'assistant']);
    assert.deepEqual(saved[1]!.parts.map((p) => p.kind), ['tool', 'text']);
    assert.equal(await listConversations(db, hub.project.id, 'Bruno').then((r) => r.length), 0, 'nobody else sees it');

    // The hub restarts: the conversation comes back from the database with the model's memory.
    forgetLive(conv.id);
    const again = await openConversation(db, hub.project.id, ALINE, conv.id, undefined);
    await runTurn(again, hub, db, 'E agora?', () => {});
    const history = fake.bodies[2].messages.map((m: any) => m.role);
    assert.deepEqual(history, ['system', 'user', 'assistant', 'tool', 'assistant', 'user'], 'the model sees the earlier turn');
    saved = await messagesOf(db, conv.id);
    assert.equal(saved.length, 4);
    await assert.rejects(() => openConversation(db, hub.project.id, { name: 'Bruno', role: 'team' }, conv.id, undefined), /outra pessoa/);
  } finally {
    await fake.close();
  }
});

test('the chat agent attaches a Figma link after the person allows it, and the audit says who and how', async () => {
  const url = 'https://www.figma.com/design/AbC123/App?node-id=12-34';
  const fake = await fakeServer([toolCall('d1', 'attach_design', { id: 'I-001', url, label: 'Tela de cancelamento' }), say('Anexado.'), toolCall('d2', 'list_designs', { id: 'I-001' }), say('Uma spec.')]);
  process.env.AIGILE_AGENT_OPENAI_MODEL = 'fake-model';
  process.env.AIGILE_AGENT_OPENAI_BASE_URL = fake.url;
  try {
    const { hub, db } = await testHub();
    await hub.call(ALINE, 'test', 'create_intent', { title: 'Cancelar', requested_by: 'Marta', problem: 'p', examples: ['a', 'b'] });
    const { openConversation, runTurn, decide } = await agent();
    const conv = await openConversation(db, hub.project.id, ALINE, undefined, 'openai');
    const events: AgentEvent[] = [];
    await runTurn(conv, hub, db, 'Anexe o frame', (e) => {
      events.push(e);
      if (e.type === 'tool_call') {
        assert.equal(e.needsApproval, true, 'attaching changes the hub, so the person allows it first');
        setTimeout(() => decide(ALINE, conv.id, e.id, true), 10);
      }
    });
    const result = events.find((e) => e.type === 'tool_result');
    assert.ok(result && result.ok, JSON.stringify(result));

    const read: AgentEvent[] = [];
    await runTurn(conv, hub, db, 'Quais specs?', (e) => read.push(e));
    const call = read.find((e) => e.type === 'tool_call');
    assert.equal(call && call.needsApproval, false, 'list_designs only reads');

    const { audit } = await import('../server/core/schema.ts');
    const rows = (await db.select().from(audit)).filter((a) => a.action === 'tool:attach_design');
    assert.deepEqual(rows.map((a) => [a.person, a.via, a.ok]), [['Aline', 'agent', true]]);
  } finally {
    await fake.close();
  }
});
