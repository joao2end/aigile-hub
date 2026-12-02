import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quoted } from '../hub/lib/meetings.mjs';
import { Store } from '../hub/lib/store.mjs';
import { clientTools } from '../hub/lib/tools-client.mjs';
import { memoryTools } from '../hub/lib/tools-memory.mjs';
import { ritualTools } from '../hub/lib/tools-rituals.mjs';
import { workTools } from '../hub/lib/tools-work.mjs';
import { handlerFor } from '../hub/server.mjs';

const CONFIG = { name: 'Loja', repositories: [], people: [{ name: 'Aline', role: 'team' }, { name: 'Rafael', role: 'team' }, { name: 'Marta', role: 'client' }] };

const TRANSCRIPT = [
  'Aline: precisamos fechar o prazo de cancelamento hoje.',
  'Marta: fica sete dias contados da entrega, porque o cliente só confere o produto quando recebe.',
  'Rafael: eu levanto até sexta quantos pedidos antigos seriam afetados.',
  'Aline: e os pedidos feitos antes da mudança, entram na regra nova?',
  'Marta: isso eu não sei, preciso ver com o jurídico. Outra coisa: preciso exportar os cancelamentos para planilha.',
].join('\n');

/** A hub in a temp folder with a clock the test moves forward. */
function hub() {
  const dir = mkdtempSync(join(tmpdir(), 'aigile-meetings-'));
  const clock = { now: new Date('2026-11-25T14:00:00Z') };
  const store = new Store(dir, () => new Date(clock.now));
  const ctx = { store, config: CONFIG, playbooks: [] };
  const tools = Object.fromEntries([...workTools(store), ...memoryTools(store), ...ritualTools(store, ctx), ...clientTools(store, ctx)].map((t) => [t.name, t.handler]));
  return { store, ctx, tools, day: (iso) => { clock.now = new Date(iso); } };
}

const meeting = (extra = {}) => ({
  title: 'Prazo de cancelamento', kind: 'online', participants: ['Aline', 'Marta', 'Rafael'], recorded_by: 'Aline',
  summary: 'O prazo de cancelamento passa a contar da entrega. Ficou em aberto se a regra vale para pedidos antigos.',
  transcript: TRANSCRIPT, transcript_source: 'gravador da chamada',
  decisions: [{ title: 'Prazo de cancelamento', decision: 'Sete dias contados da entrega', why: 'o cliente só confere o produto quando recebe', decided_by: 'Marta', quote: 'fica sete dias contados da entrega' }],
  questions: [{ question: 'A regra nova vale para pedidos feitos antes da mudança?', to: 'Marta', quote: 'e os pedidos feitos antes da mudança, entram na regra nova?' }],
  actions: [{ what: 'Levantar quantos pedidos antigos seriam afetados', owner: 'Rafael', due: '2026-11-27', quote: 'eu levanto até sexta quantos pedidos antigos seriam afetados' }],
  intents: [{ title: 'Exportar cancelamentos para planilha', requested_by: 'Marta', problem: 'Marta precisa dos cancelamentos em planilha.', quote: 'preciso exportar os cancelamentos para planilha' }],
  ...extra,
});

test('meetings: an excerpt matches whatever the case, accents, punctuation and line breaks', () => {
  assert.ok(quoted(TRANSCRIPT, 'FICA SETE DIAS, contados da\n entrega'));
  assert.ok(quoted(TRANSCRIPT, 'so confere o produto quando recebe'));
  assert.ok(!quoted(TRANSCRIPT, 'fica dez dias contados da compra'));
  assert.ok(!quoted(TRANSCRIPT, 'sete dias')); // too short to prove anything
});

test('meetings: a transcript becomes a record with decisions, questions, pending actions and draft intents', () => {
  const { store, tools } = hub();
  const out = tools.record_meeting(meeting());
  assert.match(out, /Reunião M-001 registrada/);
  assert.match(out, /intenção I-001 "Exportar cancelamentos para planilha" em rascunho/);

  const [record] = store.events({ type: 'meeting' });
  assert.deepEqual([record.meeting, record.by, record.kind, record.held_on], ['M-001', 'Aline', 'online', '2026-11-25']);
  assert.equal(record.transcript, TRANSCRIPT);

  // The decision belongs to who decided, and says who typed it.
  const decision = store.events({ type: 'decision' }).find((d) => d.meeting === 'M-001');
  assert.deepEqual([decision.by, decision.recorded_by, decision.quote], ['Marta', 'Aline', 'fica sete dias contados da entrega']);

  // The intent is a draft like any other: it does not get ready without examples.
  const intent = store.intent('I-001');
  assert.deepEqual([intent.status, intent.requested_by], ['draft', 'Marta']);
  assert.deepEqual(store.queue().unordered, ['I-001']);
  assert.throws(() => tools.set_status({ id: 'I-001', status: 'ready', by: 'Aline' }), /dois exemplos de aceite/);

  const text = tools.get_meeting({ id: 'm-001' });
  assert.match(text, /## Decisões \(1\)[\s\S]*decidido por Marta[\s\S]*trecho: "fica sete dias contados da entrega"/);
  assert.match(text, /## Dúvidas \(1\)[\s\S]*aberta/);
  assert.match(text, /## Pendências \(1\)[\s\S]*Rafael · até 2026-11-27[\s\S]*aberta/);
  assert.match(text, /## Intenções \(1\)\n- I-001 .* draft/);
  assert.match(text, /Transcrição guardada: \d+ caracteres, origem: gravador da chamada/);
  assert.doesNotMatch(text, /precisamos fechar o prazo/);
  assert.match(tools.get_meeting({ id: 'M-001', transcript: 'yes' }), /Aline: precisamos fechar o prazo/);
  assert.match(tools.list_meetings({}), /M-001 Prazo de cancelamento · 2026-11-25 · online[\s\S]*1 decisão, 1 dúvida, 1 pendência \(1 em aberto\), 1 intenção · com transcrição/);
  assert.equal(tools.list_meetings({ person: 'Thiago' }), 'Nenhuma reunião registrada.');

  // What was said can be found later, with the excerpt and the source.
  assert.match(tools.search({ query: 'jurídico' }), /reunião M-001[\s\S]*trecho da transcrição: ".*jurídico.*"[\s\S]*fonte: log\//);
});

test('meetings: the hub refuses what was not said, a decision without a present author and a repeated record', () => {
  const { store, tools } = hub();
  const refused = (extra, why) => assert.throws(() => tools.record_meeting(meeting(extra)), why);
  const decision = meeting().decisions[0];

  refused({ decisions: [{ ...decision, quote: 'o prazo é de dez dias contados da compra' }] }, /o trecho da decisão "Prazo de cancelamento" não aparece na transcrição/);
  refused({ decisions: [{ ...decision, quote: '' }] }, /veio sem o trecho da transcrição/);
  refused({ decisions: [{ ...decision, decided_by: 'Assistente de IA' }] }, /não está entre os participantes/);
  refused({ actions: [{ what: 'Avisar o suporte', owner: 'Rafael', quote: 'Rafael avisa o suporte ainda hoje sem falta' }] }, /o trecho da pendência "Avisar o suporte" não aparece/);
  refused({ actions: [{ what: 'Avisar o suporte', owner: 'Rafael', due: 'sexta' }] }, /prazo inválido/);
  refused({ questions: [{ question: 'Vale para pedidos antigos?', to: 'Marta', intent: 'I-099' }] }, /Intenção não encontrada/);
  refused({ date: '2026-11-26' }, /está no futuro/);
  refused({ participants: ['Aline'] }, /pelo menos duas pessoas/);
  refused({ kind: 'hybrid' }, /kind deve ser/);
  // A refusal records nothing at all.
  assert.equal(store.events().length, 0);
  assert.equal(store.intents().length, 0);

  tools.record_meeting(meeting());
  refused({}, /já existe a reunião M-001/);

  // Without a transcript the record comes from who was there: no excerpt is asked for.
  const notes = tools.record_meeting(meeting({ title: 'Almoço com a Marta', kind: 'in_person', transcript: '', questions: [], actions: [], intents: [], decisions: [{ ...decision, quote: undefined }] }));
  assert.match(notes, /Reunião M-002 registrada .*, sem transcrição/);
  assert.match(tools.get_meeting({ id: 'M-002' }), /presencial[\s\S]*Sem transcrição: o registro veio do relato/);
});

test('meetings: pending actions reach their owner, and the meeting reaches who did not record it', () => {
  const { store, tools, day } = hub();
  tools.record_meeting(meeting());
  const action = store.events({ type: 'action' })[0];

  assert.match(tools.status({ person: 'Rafael' }), /## Para você \(1\)\n- Pendência: Levantar quantos pedidos antigos seriam afetados · Rafael · até 2026-11-27 · reunião M-001/);
  assert.match(tools.status({}), /## Pendências abertas \(1\)/);
  assert.doesNotMatch(tools.status({ person: 'Aline' }), /Pendência:/);

  day('2026-11-26T09:00:00Z');
  const rafael = tools.checkin({ person: 'Rafael', did: 'relatório', next: 'levantamento' });
  assert.match(rafael, /## Suas pendências\n- Levantar quantos pedidos antigos/);
  assert.match(rafael, /## Reuniões registradas desde o seu último check-in\n- M-001 Prazo de cancelamento \(2026-11-25, Aline, Marta, Rafael\): O prazo de cancelamento passa a contar da entrega/);
  // Who recorded the meeting is not told about it again.
  assert.doesNotMatch(tools.checkin({ person: 'Aline', did: 'a', next: 'b' }), /Reuniões registradas/);

  day('2026-11-30T09:00:00Z');
  assert.match(tools.status({ person: 'Rafael' }), /até 2026-11-27 \(vencida\)/);
  assert.match(tools.close_action({ id: action.id, by: 'Rafael', note: '14 pedidos afetados' }), /Pendência fechada/);
  assert.throws(() => tools.close_action({ id: action.id, by: 'Rafael' }), /já foi fechada por Rafael/);
  assert.throws(() => tools.close_action({ id: 'nope', by: 'Rafael' }), /Pendência não encontrada/);
  assert.doesNotMatch(tools.status({ person: 'Rafael' }), /Pendência/);
  assert.match(tools.get_meeting({ id: 'M-001' }), /feita em 2026-11-30 por Rafael .* feita/);
  assert.match(tools.list_meetings({}), /1 pendência \(0 em aberto\)/);
  assert.match(tools.timeline({ person: 'Rafael' }), /pendência feita · Levantar quantos pedidos antigos seriam afetados: 14 pedidos afetados/);
});

test('meetings: the client sees the question and the request made for them, never the meeting or the transcript', async () => {
  const { store, ctx, tools } = hub();
  tools.record_meeting(meeting());
  const question = store.events({ type: 'question' })[0];

  const panel = tools.my_panel({ by: 'Marta' });
  assert.match(panel, /A regra nova vale para pedidos feitos antes da mudança\?/);
  assert.match(panel, /Exportar cancelamentos para planilha/);
  assert.doesNotMatch(panel, /M-001|jurídico|Levantar quantos pedidos/);
  assert.match(tools.search_my_history({ query: 'jurídico levantar pedidos antigos afetados', by: 'Marta' }), /Nada encontrado|dúvida do time/);
  assert.doesNotMatch(tools.search_my_history({ query: 'jurídico levantar pedidos antigos afetados', by: 'Marta' }), /jurídico|reunião|Levantar/);

  // The client's answer closes the question the meeting opened.
  tools.answer({ question_id: question.id, answer: 'Não, só para pedidos novos.', by: 'Marta' });
  assert.match(tools.get_meeting({ id: 'M-001' }), /respondida por Marta: Não, só para pedidos novos\./);

  // Over MCP: the team has the meeting tools, the client does not; the caller is who records.
  const rpc = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const team = handlerFor(ctx, 'all', CONFIG.people[1]);
  const client = handlerFor(ctx, 'all', CONFIG.people[2]);
  assert.equal((await client(rpc('get_meeting', { id: 'M-001' }))).error.code, -32602);
  const names = (await team({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools.map((t) => t.name);
  for (const name of ['record_meeting', 'list_meetings', 'get_meeting', 'close_action']) assert.ok(names.includes(name), name);
  const other = (await team(rpc('record_meeting', meeting({ title: 'Outra', transcript: '', decisions: [], questions: [], actions: [], intents: [] })))).result;
  assert.match(other.content[0].text, /não pode registrar em nome de Aline/);
  const mine = (await team(rpc('record_meeting', meeting({ title: 'Outra', recorded_by: undefined, transcript: '', decisions: [], questions: [], actions: [], intents: [] })))).result;
  assert.match(mine.content[0].text, /Reunião M-002 registrada/);
  assert.equal(store.events({ type: 'meeting' })[1].by, 'Rafael');
});

test('meetings: a meeting recorded with the transcript gets its outputs later, under the same rules', () => {
  const { store, tools } = hub();
  const { decisions, questions, actions, intents } = meeting();
  const first = tools.record_meeting(meeting({ decisions: [], questions: [], actions: [], intents: [] }));
  assert.match(first, /Nenhuma saída registrada: só o resumo e a transcrição entraram na memória/);

  assert.throws(() => tools.add_meeting_outputs({ meeting: 'M-001', recorded_by: 'Rafael' }), /informe ao menos uma decisão/);
  assert.throws(() => tools.add_meeting_outputs({ meeting: 'M-009', decisions, recorded_by: 'Rafael' }), /Reunião não encontrada/);
  assert.throws(() => tools.add_meeting_outputs({ meeting: 'M-001', decisions: [{ ...decisions[0], quote: 'o prazo é de dez dias contados da compra' }], recorded_by: 'Rafael' }), /Saídas não registradas em M-001: o trecho da decisão/);
  assert.throws(() => tools.add_meeting_outputs({ meeting: 'M-001', decisions: [{ ...decisions[0], decided_by: 'Thiago' }], recorded_by: 'Rafael' }), /não está entre os participantes/);
  assert.equal(store.events().length, 1);

  const added = tools.add_meeting_outputs({ meeting: 'm-001', decisions, questions, actions, intents, recorded_by: 'Rafael' });
  assert.match(added, /Saídas acrescentadas à reunião M-001:[\s\S]*intenção I-001/);
  assert.match(tools.list_meetings({}), /1 decisão, 1 dúvida, 1 pendência \(1 em aberto\), 1 intenção/);
  const decision = store.events({ type: 'decision' })[0];
  assert.deepEqual([decision.by, decision.recorded_by, decision.meeting], ['Marta', 'Rafael', 'M-001']);
});
