// aigile-rituals: the daily check-in (person with the AI, no meeting), the client conversation
// and the harness review.
import { weekMetrics } from '../tools/flow-metrics.mjs';
import { list, schema, str } from './rpc.mjs';
import { isClient } from './config.mjs';
import { actionLine, countsLine, openActions, outputsOf } from './meetings.mjs';
import { isConfirmed, listItems, samePerson, slug } from './store.mjs';
import { ledgerFromGitHub } from './tools-repo.mjs';
import { statusView, transition, waitingVerification } from './tools-work.mjs';

const bullets = (xs) => xs.map((x) => `- ${x}`).join('\n');
const label = (i) => `${i.id} ${i.title}`;

/** What reached the hub through the client channel, as lines of text. */
const channelLines = (events) => events.filter((e) => e.channel === 'client').map((e) => {
  if (e.type === 'intent_created') return `${e.by} ${e.kind === 'problem' ? 'relatou um problema' : 'fez um pedido'}: ${e.intent} ${e.title} [${e.id}]`;
  if (e.type === 'answer') return `${e.by} respondeu "${e.asked}": ${e.answer} [${e.id}]`;
  if (e.type === 'client_confirmation') return `${e.by} ${e.ok ? 'confirmou os exemplos de' : 'pediu correção em'} ${e.intent}${e.correction ? `: ${e.correction}` : ''} [${e.id}]`;
  if (e.type === 'client_decision') return `${e.by} ${e.result === 'accepted' ? 'aceitou' : 'recusou'} ${e.intent}${e.reason ? `: ${e.reason}` : ''} [${e.id}]`;
  return `${e.by}: ${e.type} [${e.id}]`;
});

export function ritualTools(store, ctx = {}) {
  return [
    {
      name: 'checkin',
      description: 'Check-in diário de uma pessoa com a IA, no lugar da reunião diária. Registra o que ela fez, o que vai fazer e os bloqueios, e devolve o que mudou para ela desde o último check-in: verificações que dependem dela, respostas às dúvidas dela, decisões sobre os itens dela, as pendências dela, as reuniões registradas por outras pessoas e quem precisa da ajuda dela. Pergunte à pessoa; não preencha por ela.',
      actor: 'person',
      inputSchema: schema({
        person: str('Nome da pessoa.'), did: str('O que fez desde o último check-in.'), next: str('O que vai fazer agora.'),
        blockers: list('O que está travando o trabalho (lista vazia se nada).'), help_from: str('De quem precisa de ajuda, se precisa.'),
      }, ['person', 'did', 'next']),
      handler: ({ person, did, next, blockers = [], help_from }) => {
        const previous = store.latestCheckins().find((c) => samePerson(c.by, person));
        const since = previous?.at ?? '';
        const mine = new Set(store.intents().filter((i) => samePerson(i.owner, person) || samePerson(i.requested_by, person)).map((i) => i.id));
        const news = store.events().filter((e) => e.at > since && !samePerson(e.by, person));
        const myQuestions = new Set(store.events({ type: 'question' }).filter((q) => samePerson(q.by, person)).map((q) => q.id));
        const e = store.append('checkin', person, { did, next, blockers, help_from });

        const out = [`Check-in registrado [${e.id}].`, ''];
        const add = (title, items) => { if (items.length) out.push(`## ${title}`, bullets(items), ''); };
        add('Verificar antes de começar item novo', waitingVerification(store, person).map((i) => `${label(i)} (responsável ${i.owner}, risco ${i.risk})`));
        add('Respostas às suas dúvidas', news.filter((x) => x.type === 'answer' && myQuestions.has(x.question)).map((x) => `${x.asked}: ${x.answer} · ${x.by} [${x.id}]`));
        add('Chegou pelo canal do cliente', channelLines(news.filter((x) => !(x.type === 'answer' && myQuestions.has(x.question)))));
        add('Decisões sobre os seus itens', news.filter((x) => x.type === 'decision' && mine.has(x.intent)).map((x) => `${x.title}: ${x.decision} · ${x.by} [${x.id}]`));
        add('Aprovações dos seus itens', news.filter((x) => x.type === 'approval' && mine.has(x.intent)).map((x) => `${x.intent} aprovada por ${x.by}`));
        add('Suas pendências', openActions(store, person).map((a) => actionLine(a, store.today())));
        // Meetings someone else recorded: the context reaches who was not there (or did not write it down).
        add('Reuniões registradas desde o seu último check-in', news.filter((x) => x.type === 'meeting').map((m) => `${m.meeting} ${m.title} (${m.held_on}, ${m.participants.join(', ')}): ${m.summary} · ${countsLine(outputsOf(store, m.meeting))} [${m.id}]`));
        add('Pedem a sua ajuda', store.latestCheckins().filter((c) => c.help_from && samePerson(c.help_from, person) && c.blockers?.length).map((c) => `${c.by}: ${c.blockers.join('; ')} [${c.id}]`));
        add('Dúvidas para você', store.openQuestions().filter((q) => samePerson(q.to, person)).map((q) => `${q.id}: ${q.question}`));
        if (out.length === 2) out.push('Nada mudou para você desde o último check-in.');
        if (blockers.length && !help_from) out.push('Você informou bloqueio sem dizer de quem precisa. Se souber, informe em help_from para a pessoa ser avisada no check-in dela.');
        return out.join('\n');
      },
    },
    {
      name: 'team_digest',
      description: 'Resumo dos check-ins do time: bloqueios abertos, pedidos de ajuda e o estado do fluxo. Serve para quem quer saber como o time está sem reunir ninguém. Não compara pessoas.',
      inputSchema: schema({ since: str('A partir desta data (AAAA-MM-DD). Padrão: hoje.') }),
      handler: ({ since }) => {
        const from = since ?? store.today();
        const checkins = store.events({ type: 'checkin', since: from });
        const lines = checkins.map((c) => `${c.at.slice(0, 10)} · ${c.by} · fez: ${c.did} · vai fazer: ${c.next}${c.blockers?.length ? ` · BLOQUEIO: ${c.blockers.join('; ')}${c.help_from ? ` (precisa de ${c.help_from})` : ''}` : ''} [${c.id}]`);
        return [`# Check-ins desde ${from}`, '', lines.length ? bullets(lines) : 'Nenhum check-in no período.', '', statusView(store)].join('\n');
      },
    },
    {
      name: 'client_brief',
      description: 'Dados para preparar a Conversa com o cliente: o que mostrar e entregar, as dúvidas abertas agrupadas, as intenções em rascunho a confirmar e o que o cliente já resolveu pelo canal dele desde a última Conversa.',
      inputSchema: schema({}),
      handler: () => {
        const intents = store.intents();
        const queue = store.queue();
        const show = intents.filter((i) => i.status === 'verifying' && i.approved_by);
        const notApproved = intents.filter((i) => i.status === 'verifying' && !i.approved_by);
        const questions = store.openQuestions().filter((q) => slug(q.to) === 'cliente' || isClient(ctx.config, q.to));
        const confirmed = store.clientConfirmations();
        const lastTalk = store.events({ type: 'client_conversation' }).at(-1)?.at ?? '';
        const viaChannel = channelLines(store.events().filter((e) => e.at > lastTalk));
        const drafts = intents.filter((i) => i.status === 'draft' && !isConfirmed(confirmed, i)).sort((a, b) => [...queue.ordered, ...queue.unordered].indexOf(a.id) - [...queue.ordered, ...queue.unordered].indexOf(b.id)).slice(0, 5);
        const out = ['# Conversa com o cliente', ''];
        out.push(`## Mostrar e entregar (${show.length})`, show.length ? show.map((i) => `### ${label(i)} · pedido por ${i.requested_by}\n${bullets(listItems(i.sections['Exemplos de aceite']).map((x) => `demonstrar: ${x}`))}`).join('\n') : 'Nada aprovado para mostrar.', '');
        if (notApproved.length) out.push(`Ainda sem aprovação humana, não mostrar como pronto: ${notApproved.map(label).join('; ')}.`, '');
        out.push(`## Dúvidas para o cliente (${questions.length})`, questions.length ? bullets(questions.map((q) => `${q.id}${q.intent ? ` (${q.intent})` : ''}: ${q.question}${q.options?.length ? ` Opções: ${q.options.join(' | ')}` : ''}`)) : 'Nenhuma.', '');
        out.push(`## Intenções a confirmar (${drafts.length})`, drafts.length ? drafts.map((i) => `### ${label(i)}\n${i.sections['Exemplos de aceite'] ?? ''}`).join('\n') : 'Nenhuma.', '');
        if (viaChannel.length) out.push(`## Já resolvido pelo canal do cliente desde a última Conversa (${viaChannel.length})`, bullets(viaChannel), '');
        out.push(`Topo da fila: ${queue.ordered.slice(0, 3).join(', ') || '(fila sem ordem)'}. A ordenar: ${queue.unordered.join(', ') || 'nada'}.`);
        return out.join('\n');
      },
    },
    {
      name: 'record_client_conversation',
      description: 'Registra o resultado da Conversa com o cliente: itens aceitos, itens recusados (com a explicação), respostas às dúvidas e pedidos novos. Quem aceita ou recusa é quem pediu o item; registre só o que foi dito.',
      actor: 'by',
      inputSchema: schema({
        by: str('Quem conduziu a conversa (Dono da intenção).'),
        accepted: list('Ids dos itens aceitos.'),
        rejected: list('Itens recusados.', { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] }),
        answers: list('Respostas às dúvidas.', { type: 'object', properties: { question_id: { type: 'string' }, answer: { type: 'string' }, answered_by: { type: 'string' } }, required: ['question_id', 'answer'] }),
        new_requests: list('Pedidos novos, em uma frase cada. Entram como anotação; use create_intent depois.'),
      }, ['by']),
      handler: ({ by, accepted = [], rejected = [], answers = [], new_requests = [] }) => {
        const out = [];
        // The builders are not in the meeting (Aigile v5): each outcome is recorded as a decision on
        // the item, so whoever built it reads it at the next check-in.
        for (const id of accepted) {
          out.push(transition(store, { id, status: 'accepted', by }));
          store.append('decision', by, { title: `${id} aceita na Conversa com o cliente`, decision: 'Aceita', why: 'Conversa com o cliente', intent: id });
        }
        for (const r of rejected) {
          out.push(transition(store, { id: r.id, status: 'ready', by, reason: r.reason }));
          store.append('decision', by, { title: `${r.id} recusada na Conversa com o cliente`, decision: 'Volta para a fila', why: r.reason, intent: r.id });
        }
        for (const a of answers) {
          const q = store.openQuestions().find((x) => x.id === a.question_id);
          if (!q) { out.push(`Dúvida não encontrada ou já respondida: ${a.question_id}.`); continue; }
          store.append('answer', a.answered_by ?? 'cliente', { question: q.id, answer: a.answer, intent: q.intent, asked: q.question });
          out.push(`Resposta registrada para ${q.id}.`);
        }
        store.append('client_conversation', by, { accepted, rejected: rejected.map((r) => r.id), answers: answers.length, new_requests });
        if (new_requests.length) out.push(`Pedidos novos anotados (${new_requests.length}). Crie as intenções com create_intent.`);
        return out.join('\n') || 'Conversa registrada, sem mudanças.';
      },
    },
    {
      name: 'harness_review_data',
      description: 'Dados para a Revisão do harness: fluxo por semana, itens recusados, itens parados em verificação, pendências do Registro de IA e as mudanças do harness ainda abertas. O time escolhe a mudança; a IA só propõe.',
      inputSchema: schema({ since: str('A partir desta data (AAAA-MM-DD). Padrão: 7 dias atrás.') }),
      handler: async ({ since }) => {
        const from = since ?? new Date(store.now().getTime() - 7 * 864e5).toISOString().slice(0, 10);
        const ledger = await ledgerFromGitHub(ctx, from).catch((err) => err);
        const intents = store.intents();
        const rows = weekMetrics(intents).slice(-4);
        const f = (x) => (x === null ? '-' : x.toFixed(1));
        const reopened = intents.filter((i) => Number(i.reopened) > 0);
        const stuck = intents.filter((i) => i.status === 'verifying');
        const sentBack = store.events({ type: 'decision', since: from }).filter((d) => /voltou para construção/.test(d.title));
        const open = store.harness().split(/\r?\n/).filter((l) => /^\|\s*\d{4}-\d{2}-\d{2}/.test(l) && /\|\s*\|\s*$/.test(l));
        return [
          '# Revisão do harness', '',
          '## Fluxo por semana', rows.length ? bullets(rows.map((r) => `${r.week}: ${r.accepted} aceitos · laço ${f(r.loopTime)} dias · retrabalho ${Math.round(r.rework * 100)}%`)) : 'Ainda não há item aceito.', '',
          `## Itens recusados pelo cliente (${reopened.length})`, bullets(reopened.map((i) => `${label(i)} · ${i.reopened}x · ${(i.sections.Recusas ?? '').replace(/\n/g, ' ')}`)) || 'Nenhum.', '',
          `## Achados na verificação (${sentBack.length})`, bullets(sentBack.map((d) => `${d.intent}: ${d.why || 'sem descrição'} · achado por ${d.by} [${d.id}]`)) || 'Nenhum.', '',
          `## Em verificação agora (${stuck.length})`, bullets(stuck.map((i) => `${label(i)} · responsável ${i.owner} · ${i.approved_by ? `aprovada por ${i.approved_by}` : 'sem aprovação'}`)) || 'Nenhum.', '',
          '## Pendências do Registro de IA', ledger === null ? 'Nenhum repositório conectado ao hub.' : ledger instanceof Error ? `Não foi possível ler os commits: ${ledger.message}` : bullets(ledger) || 'Nenhuma.', '',
          `## Mudanças do harness a conferir (${open.length})`, open.join('\n') || 'Nenhuma aberta.', '',
          `## Exceções registradas desde ${from}`, bullets(store.events({ type: 'decision', since: from }).filter((d) => /Exceção|alterados na construção/.test(`${d.decision} ${d.title}`)).map((d) => `${d.title}: ${d.why} · ${d.by} [${d.id}]`)) || 'Nenhuma.',
        ].join('\n');
      },
    },
    {
      name: 'update_harness',
      description: 'Grava o texto do harness depois de uma edição pedida pelo Guardião do harness: preencher o resultado de uma mudança conferida, acrescentar ou tirar uma regra de ouro, corrigir o mapa. Leia antes com get_harness (aigile-memory) e envie o texto inteiro.',
      actor: 'by',
      inputSchema: schema({ text: str('O texto completo do harness, em Markdown.'), why: str('O que mudou e por quê.'), by: str('Quem pediu a edição (Guardião do harness).') }, ['text', 'why', 'by']),
      handler: ({ text, why, by }) => {
        if (!/^# /.test(text.trim()) || text.trim().length < 80) throw new Error('Envie o texto inteiro do harness, começando pelo título. Leia antes com get_harness.');
        store.saveHarness(`${text.trim()}\n`);
        const e = store.append('harness_change', by, { change: why, where: 'harness', metric: '-' });
        return `Harness gravado [${e.id}].`;
      },
    },
    {
      name: 'record_harness_change',
      description: 'Registra a mudança no harness escolhida pelo time na Revisão, com dono e métrica do painel. Acrescenta a linha na tabela "Mudanças" de harness.md. Uma mudança nova por semana.',
      actor: 'by',
      inputSchema: schema({
        change: str('A mudança.'), where: str('Onde ela vive: regra de ouro, teste, regra de lint, contexto dos agentes ou ajuste de agente.'),
        owner: str('Dono da mudança.'), metric: str('Métrica do painel e o alvo, por exemplo "retrabalho abaixo de 20%".'),
        value_now: str('Valor da métrica hoje.'), check_on: str('Data de conferência (AAAA-MM-DD).'), by: str('Quem registra (Guardião do harness).'),
      }, ['change', 'where', 'owner', 'metric', 'value_now', 'check_on', 'by']),
      handler: ({ change, where, owner, metric, value_now, check_on, by }) => {
        const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
        const row = `| ${store.today()} | ${cell(change)} | ${cell(where)} | ${cell(owner)} | ${cell(metric)} | ${cell(value_now)} | ${cell(check_on)} | |`;
        const text = store.harness() || '# Harness\n';
        const header = '| Criada em | Mudança no harness | Onde vive | Dono | Métrica | Valor ao criar | Conferir em | Resultado |\n|---|---|---|---|---|---|---|---|';
        store.saveHarness(text.includes('| Criada em |') ? `${text.trimEnd()}\n${row}\n` : `${text.trimEnd()}\n\n## Mudanças\n\n${header}\n${row}\n`);
        const e = store.append('harness_change', by, { change, where, owner, metric, value_now, check_on });
        return `Mudança registrada em harness.md [${e.id}]. Aplique-a onde ela vive (${where}) e confira em ${check_on}.`;
      },
    },
  ];
}
