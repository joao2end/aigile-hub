#!/usr/bin/env node
// A tour of the hub through MCP, the way an assistant talks to it: plain JSON-RPC over HTTP, each
// person with their own token. It walks one client request around the whole loop
// (request -> question -> confirmation -> ready -> building -> evidence -> approval -> acceptance)
// and tries the moves the rules forbid, checking that the hub refuses each one.
//   node tools/mcp-tour.mjs [--url http://127.0.0.1:8788] [--json out.json]
// The URL must be a demo hub (`node server.mjs demo`): the tour takes the tokens from /painel/demo
// and writes to that hub. Exit code 1 when any step does not behave as expected.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** Runs the tour against a demo hub. Returns the steps, each with `pass` (it behaved as expected). */
export async function runTour(base, { onStep = () => {} } = {}) {
  const demo = await (await fetch(`${base}/painel/demo`)).json();
  const who = (name) => demo.people.find((p) => p.name === name) ?? demo.people.find((p) => p.role === name);
  const team = demo.people.filter((p) => p.role === 'team');
  const clients = demo.people.filter((p) => p.role === 'client');
  const builder = who('Mariana') ?? team[0];
  const verifier = who('Pedro') ?? team.find((p) => p !== builder);
  const owner = who('Aline') ?? team.find((p) => p !== builder && p !== verifier);
  const [client, otherClient] = clients;

  let id = 0;
  const post = async (person, body, path = '/mcp') => {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (person) headers.Authorization = `Bearer ${person.token}`;
    const res = await fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, json, text };
  };
  const rpc = (person, method, params, path) => post(person, { jsonrpc: '2.0', id: ++id, method, params }, path);

  const steps = [];
  const step = (s) => { s.n = steps.length + 1; steps.push(s); onStep(s); return s; };
  /** A tools/call; `expect` is 'ok' or 'refused'. */
  const call = async (person, tool, args, expect, title) => {
    const r = await rpc(person, 'tools/call', { name: tool, arguments: args });
    const result = r.json?.result;
    const text = result?.content?.[0]?.text ?? r.json?.error?.message ?? r.text;
    const refused = r.status !== 200 || !!r.json?.error || !!result?.isError;
    return step({ title, who: person.name, role: person.role, method: 'tools/call', tool, args, expect, got: refused ? 'refused' : 'ok', pass: (expect === 'refused') === refused, text });
  };

  // 1. The handshake an assistant does when it connects.
  const init = await rpc(builder, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'aigile-mcp-tour', version: '1' } });
  const info = init.json?.result;
  step({ title: 'O assistente se conecta ao hub (initialize)', who: builder.name, role: builder.role, method: 'initialize', expect: 'ok', got: info ? 'ok' : 'refused', pass: !!info?.serverInfo && info.instructions.includes(`conectado: ${builder.name}`), text: info ? `${info.serverInfo.name} ${info.serverInfo.version} · protocolo ${info.protocolVersion}\n${info.instructions}` : init.text });
  const note = await post(builder, { jsonrpc: '2.0', method: 'notifications/initialized' });
  step({ title: 'O assistente confirma a conexão (notifications/initialized)', who: builder.name, role: builder.role, method: 'notifications/initialized', expect: 'ok', got: note.status < 300 ? 'ok' : 'refused', pass: note.status === 202 || note.status === 204, text: `HTTP ${note.status}` });

  const teamTools = (await rpc(builder, 'tools/list')).json?.result?.tools ?? [];
  const prompts = (await rpc(builder, 'prompts/list')).json?.result?.prompts ?? [];
  step({ title: 'Ferramentas e roteiros de quem é do time', who: builder.name, role: builder.role, method: 'tools/list', expect: 'ok', got: 'ok', pass: teamTools.length > 20 && prompts.length > 0, text: `${teamTools.length} ferramentas: ${teamTools.map((t) => t.name).join(', ')}\n${prompts.length} roteiros: ${prompts.map((p) => p.name).join(', ')}` });
  const clientTools = (await rpc(client, 'tools/list')).json?.result?.tools ?? [];
  step({ title: 'Ferramentas do cliente: só o canal dele', who: client.name, role: client.role, method: 'tools/list', expect: 'ok', got: 'ok', pass: clientTools.length > 0 && clientTools.length < 10 && !clientTools.some((t) => t.name === 'status'), text: `${clientTools.length} ferramentas: ${clientTools.map((t) => t.name).join(', ')}` });

  // 2. Access: no token, the wrong server, a tool outside the role.
  const anon = await rpc(undefined, 'tools/list');
  step({ title: 'Sem token, o hub não responde', who: 'sem token', role: '-', method: 'tools/list', expect: 'refused', got: anon.status === 401 ? 'refused' : 'ok', pass: anon.status === 401, text: `HTTP ${anon.status}: ${anon.text}` });
  const wrong = await rpc(client, 'tools/list', undefined, '/mcp/work');
  step({ title: 'O cliente não alcança o servidor do time', who: client.name, role: client.role, method: 'tools/list', expect: 'refused', got: wrong.status === 403 ? 'refused' : 'ok', pass: wrong.status === 403, text: `HTTP ${wrong.status}: ${wrong.text}` });
  await call(client, 'status', {}, 'refused', 'O cliente tenta ver a visão interna do time');

  // 3. One request around the loop.
  const request = await call(client, 'new_request', {
    title: 'Exportar tarefas para CSV',
    problem: 'Preciso mandar a lista de tarefas para a contabilidade toda sexta; hoje copio uma por uma.',
    examples: [
      'Dado que tenho 3 tarefas, quando clico em Exportar, então baixo um arquivo CSV com 3 linhas e o cabeçalho titulo;feita;criada_em',
      'Dado que não tenho tarefas, quando clico em Exportar, então vejo a mensagem "Nada para exportar" e nenhum arquivo é baixado',
    ],
  }, 'ok', 'O cliente faz um pedido novo pelo canal dele');
  const intent = /I-\d+/.exec(request.text)?.[0];
  const question = await call(builder, 'open_question', { question: 'No CSV, a data vai como 05/12/2026 ou 2026-12-05?', to: 'cliente', intent, options: ['05/12/2026: abre certo no Excel em português', '2026-12-05: padrão que outros sistemas leem'] }, 'ok', 'Quem vai construir abre uma dúvida para o cliente');
  const qid = /\[([^\]]+)\]/.exec(question.text)?.[1];
  await call(owner, 'set_status', { id: intent, status: 'ready' }, 'refused', 'Regra: com dúvida aberta, a intenção não fica pronta');
  await call(client, 'my_panel', {}, 'ok', 'O cliente abre o painel dele');
  await call(client, 'answer', { question_id: qid, answer: '05/12/2026, a contabilidade abre no Excel.' }, 'ok', 'O cliente responde a dúvida');
  await call(client, 'confirm_request', { id: intent, ok: true }, 'ok', 'O cliente confirma os exemplos de aceite');
  await call(owner, 'set_status', { id: intent, status: 'ready', reason: 'Confirmada pelo cliente no canal' }, 'ok', 'O Dono da intenção põe o item como pronto');
  await call(builder, 'set_status', { id: intent, status: 'building' }, 'ok', 'Quem constrói puxa o item');
  await call(builder, 'set_status', { id: intent, status: 'verifying' }, 'refused', 'Regra: sem evidência, não vai para verificação');
  await call(builder, 'set_status', { id: intent, status: 'verifying', evidence: 'Exemplo 1: export.test.ts "exporta 3 tarefas" passou. Exemplo 2: export.test.ts "lista vazia" passou. Não verificado: arquivos com mais de 10 mil linhas.', demo: 'Ambiente de teste, menu Tarefas > Exportar' }, 'ok', 'Quem constrói entrega com evidência');
  await call(builder, 'approve', { id: intent }, 'refused', 'Regra: ninguém aprova o próprio trabalho');
  await call(builder, 'approve', { id: intent, approver: verifier.name }, 'refused', 'Regra: ninguém registra em nome de outra pessoa');
  await call(verifier, 'approve', { id: intent }, 'ok', 'Outra pessoa do time verifica e aprova');
  if (otherClient) await call(otherClient, 'accept_delivery', { id: intent }, 'refused', 'Regra: só quem pediu aceita a entrega');
  await call(client, 'accept_delivery', { id: intent }, 'ok', 'O cliente aceita a entrega pelo canal');
  await call(builder, 'timeline', { intent }, 'ok', 'A memória do hub guarda o caminho inteiro');

  // 4. The panel reads the same data.
  const state = await (await fetch(`${base}/painel/estado`, { headers: { Authorization: `Bearer ${builder.token}` } })).json();
  const done = state.intents.find((i) => i.id === intent);
  step({ title: 'O painel mostra o item aceito', who: builder.name, role: builder.role, method: 'GET /painel/estado', expect: 'ok', got: done ? 'ok' : 'refused', pass: done?.status === 'accepted', text: done ? `${done.id} ${done.title}: ${done.status} em ${done.accepted}, aprovado por ${done.approved_by}` : 'não encontrado' });
  return { intent, steps };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:8788' }, json: { type: 'string' } } });
  const { intent, steps } = await runTour(values.url, {
    onStep: (s) => console.log(`${s.pass ? 'ok   ' : 'FALHA'} ${String(s.n).padStart(2)}. ${s.title} · ${s.who}${s.tool ? ` · ${s.tool}` : ''} → ${s.got === 'refused' ? 'recusado' : 'aceito'}\n        ${s.text.split('\n')[0].slice(0, 160)}`),
  });
  if (values.json) writeFileSync(values.json, JSON.stringify({ url: values.url, intent, steps }, null, 1));
  const failed = steps.filter((s) => !s.pass).length;
  console.log(`\n${steps.length - failed} de ${steps.length} passos como esperado (${intent}).`);
  process.exit(failed ? 1 : 0);
}
