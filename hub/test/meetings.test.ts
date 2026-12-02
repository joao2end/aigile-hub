import { test } from 'node:test';
import assert from 'node:assert/strict';
import { READ_ONLY_TOOLS } from '../server/core/agent/types.ts';
import * as t from '../server/core/schema.ts';
import { ALINE, BRUNO, MARTA, testHub } from './helpers.ts';

const TRANSCRIPT = [
  'Aline: precisamos fechar o prazo de cancelamento hoje.',
  'Marta: fica sete dias contados da entrega, porque o cliente só confere o produto quando recebe.',
  'Bruno: eu levanto até sexta quantos pedidos antigos seriam afetados.',
  'Marta: outra coisa, preciso exportar os cancelamentos para planilha.',
].join('\n');

const MEETING = {
  title: 'Prazo de cancelamento', kind: 'online', participants: ['Aline', 'Marta', 'Bruno'],
  summary: 'O prazo de cancelamento passa a contar da entrega.', transcript: TRANSCRIPT, transcript_source: 'gravador da chamada',
};
const OUTPUTS = {
  decisions: [{ title: 'Prazo de cancelamento', decision: 'Sete dias contados da entrega', why: 'o cliente só confere o produto quando recebe', decided_by: 'Marta', quote: 'fica sete dias contados da entrega' }],
  questions: [{ question: 'A regra vale para pedidos antigos?', to: 'Marta' }],
  actions: [{ what: 'Levantar pedidos antigos afetados', owner: 'Bruno', due: '2026-11-27', quote: 'eu levanto até sexta quantos pedidos antigos seriam afetados' }],
  intents: [{ title: 'Exportar cancelamentos', requested_by: 'Marta', problem: 'Marta precisa dos cancelamentos em planilha.' }],
};

test('a meeting with its transcript and outputs is one transaction; a refusal leaves the database as it was', async () => {
  const { hub, db, database } = await testHub();
  const count = async () => [(await db.select().from(t.events)).length, (await db.select().from(t.intents)).length];

  // One excerpt that was never said refuses everything, including the outputs that were fine.
  const bad = { ...OUTPUTS, actions: [{ ...OUTPUTS.actions[0]!, quote: 'Bruno entrega o levantamento amanhã cedo' }] };
  const refused = await hub.call(ALINE, 'ui', 'record_meeting', { ...MEETING, ...bad });
  assert.equal(refused.ok, false);
  assert.match(refused.text, /o trecho da pendência .* não aparece na transcrição/);
  assert.deepEqual(await count(), [0, 0]);

  const ok = await hub.call(ALINE, 'ui', 'record_meeting', { ...MEETING, ...OUTPUTS });
  assert.ok(ok.ok, ok.text);
  assert.match(ok.text, /Reunião M-001 registrada/);
  const events = await db.select().from(t.events);
  assert.deepEqual(events.map((e) => [e.type, e.by]).sort(), [['action', 'Aline'], ['decision', 'Marta'], ['intent_created', 'Aline'], ['meeting', 'Aline'], ['question', 'Aline']]);
  const decision = events.find((e) => e.type === 'decision')!.data as any;
  assert.deepEqual([decision.meeting, decision.recorded_by, decision.quote], ['M-001', 'Aline', 'fica sete dias contados da entrega']);
  assert.equal(((await db.select().from(t.intents))[0]!.data as any).status, 'draft');

  // The owner sees the pending action and closes it; the meeting shows the state of each output.
  assert.match((await hub.call(BRUNO, 'mcp', 'status', { person: 'Bruno' })).text, /Pendência: Levantar pedidos antigos afetados/);
  const action = events.find((e) => e.type === 'action')!;
  assert.ok((await hub.call(BRUNO, 'mcp', 'close_action', { id: action.id, note: '14 pedidos' })).ok);
  const view = (await hub.call(BRUNO, 'mcp', 'get_meeting', { id: 'M-001' })).text;
  assert.match(view, /feita em 2026-11-23 por Bruno/);
  assert.doesNotMatch(view, /precisamos fechar o prazo/);
  assert.match((await hub.call(BRUNO, 'mcp', 'get_meeting', { id: 'M-001', transcript: 'yes' })).text, /Aline: precisamos fechar o prazo/);

  // The client channel does not reach meetings.
  assert.equal((await hub.call(MARTA, 'mcp', 'get_meeting', { id: 'M-001' })).ok, false);
  assert.equal((await hub.call(MARTA, 'mcp', 'record_meeting', MEETING)).ok, false);
  await database.close();
});

test('outputs can be added later to a recorded meeting; long texts are cut in the audit, not in the record', async () => {
  const { hub, db, database } = await testHub();
  const long = `${TRANSCRIPT}\n${'Aline: seguimos conversando sobre outros assuntos do projeto. '.repeat(120)}`.trim();
  assert.ok((await hub.call(ALINE, 'agent', 'record_meeting', { ...MEETING, transcript: long })).ok);
  const added = await hub.call(BRUNO, 'agent', 'add_meeting_outputs', { meeting: 'M-001', ...OUTPUTS });
  assert.ok(added.ok, added.text);
  assert.match((await hub.call(ALINE, 'ui', 'list_meetings', {})).text, /1 decisão, 1 dúvida, 1 pendência \(1 em aberto\), 1 intenção · com transcrição/);

  const record = (await db.select().from(t.events)).find((e) => e.type === 'meeting')!.data as any;
  assert.equal(record.transcript, long);
  const audit = (await db.select().from(t.audit)).find((a) => a.action === 'tool:record_meeting')!;
  const kept = (audit.args as any).transcript as string;
  assert.ok(kept.length < long.length && kept.endsWith('cortado na auditoria]'), 'the audit keeps the start of the transcript');
  assert.equal(audit.via, 'agent');

  // The chat runs the two reading tools at once; the three that write wait for the person.
  for (const name of ['list_meetings', 'get_meeting']) assert.ok(READ_ONLY_TOOLS.has(name), name);
  for (const name of ['record_meeting', 'add_meeting_outputs', 'close_action']) assert.ok(!READ_ONLY_TOOLS.has(name), name);
  await database.close();
});
