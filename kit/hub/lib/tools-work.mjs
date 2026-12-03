// aigile-work: the intent queue and the intent loop. Replaces the board: `status` is the view.
import { forecast, weekMetrics, whenReady } from '../tools/flow-metrics.mjs';
import { designsOf, describeDesign, parseDesignUrl, touchesUi } from './design.mjs';
import { describeFile, fileById, filesOf } from './files.mjs';
import { actionLine, openActions } from './meetings.mjs';
import { list, schema, str } from './rpc.mjs';
import { confirmationOf, listItems, samePerson, STATUSES } from './store.mjs';

const numbered = (xs) => xs.map((x, i) => `${i + 1}. ${x}`).join('\n');
const bullets = (xs) => xs.map((x) => `- ${x}`).join('\n');
const label = (i) => `${i.id} ${i.title}`;

/** Heading of the evidence block that collect_evidence reads from the repository. */
export const REPO_EVIDENCE_MARK = '### Do repositório';
/** New written evidence replaces the old written part and keeps the block read from the repository. */
export const withWrittenEvidence = (current = '', written) => {
  const at = current.indexOf(REPO_EVIDENCE_MARK);
  return [written.trim(), at < 0 ? '' : current.slice(at).trim()].filter(Boolean).join('\n\n');
};

/** Intents in verifying with no human approval that this person may verify (not the owner). */
export const waitingVerification = (store, person) =>
  store.intents().filter((i) => i.status === 'verifying' && !i.approved_by && !samePerson(i.owner, person));

/** Moves an intent to another status, enforcing the framework rules. Returns a line of text. */
export function transition(store, { id, status, by, reason, override_reason: override, evidence, demo }) {
  const intent = store.intent(id);
  const from = intent.status;
  if (!STATUSES.includes(status)) throw new Error(`Status desconhecido: ${status}. Use ${STATUSES.join(', ')}.`);
  const refuse = (why) => { throw new Error(`${intent.id} não pode ir de ${from} para ${status}: ${why}`); };

  if (status === 'ready' && from === 'draft') {
    if (listItems(intent.sections['Exemplos de aceite']).length < 2) refuse('a intenção precisa de pelo menos dois exemplos de aceite.');
    const open = store.openQuestions().filter((q) => q.intent === intent.id);
    if (open.length) refuse(`há ${open.length} dúvida(s) aberta(s): ${open.map((q) => q.id).join(', ')}.`);
    if (touchesUi(intent) && !designsOf(store, intent.id).length) refuse('a intenção mexe na interface e não tem spec de interface. Anexe o link do frame ou do protótipo (attach_design), ou marque ui: no se ela não mexe na interface.');
    store.append('decision', by, { title: `Intenção ${intent.id} confirmada`, decision: 'Pronta para construir', why: reason ?? 'confirmada com quem pediu', intent: intent.id });
  } else if (status === 'building' && from === 'ready') {
    const waiting = waitingVerification(store, by);
    if (waiting.length && !override) {
      refuse(`terminar antes de começar. Esperando verificação: ${waiting.map(label).join('; ')}. Verifique primeiro, ou informe override_reason.`);
    }
    if (waiting.length) store.append('decision', by, { title: `${intent.id} iniciada com verificação pendente`, decision: 'Exceção à regra de terminar antes de começar', why: override, intent: intent.id });
    intent.owner = by;
    intent.started ||= store.today();
  } else if (status === 'verifying' && from === 'building') {
    if (evidence) intent.sections['Evidência'] = withWrittenEvidence(intent.sections['Evidência'], evidence);
    if (demo) intent.sections['Como ver'] = demo;
    if (!intent.sections['Evidência']?.trim()) refuse('falta a evidência (qual teste cobre cada exemplo de aceite e o resultado).');
  } else if (status === 'building' && from === 'verifying') {
    intent.approved_by = '';
    store.append('decision', by, { title: `${intent.id} voltou para construção`, decision: 'Achado na verificação', why: reason ?? '', intent: intent.id });
  } else if (status === 'accepted' && from === 'verifying') {
    if (!intent.approved_by) refuse('falta a aprovação de outra pessoa (ferramenta approve).');
    intent.accepted = store.today();
  } else if (status === 'ready' && from === 'verifying') {
    intent.approved_by = '';
    intent.reopened = Number(intent.reopened || 0) + 1;
    intent.sections.Recusas = [intent.sections.Recusas, `- ${store.today()}: ${reason ?? 'sem explicação registrada'}`].filter(Boolean).join('\n');
  } else if (status === 'dropped') {
    if (!reason) refuse('informe o motivo (reason).');
    store.append('decision', by, { title: `${intent.id} descartada`, decision: 'Não será feita', why: reason, intent: intent.id });
  } else {
    refuse('essa passagem não existe no laço (draft → ready → building → verifying → accepted).');
  }
  intent.status = status;
  store.saveIntent(intent);
  if (['accepted', 'dropped'].includes(status)) store.saveQueue(store.queue());
  return `${intent.id}: ${from} → ${status}. (${intent.file})`;
}

export function statusView(store, person) {
  const intents = store.intents();
  const by = (s) => intents.filter((i) => i.status === s);
  const queue = store.queue();
  const order = (i) => { const n = queue.ordered.indexOf(i.id); return n < 0 ? 1e6 : n; };
  const questions = store.openQuestions();
  const section = (title, items) => (items.length ? [`## ${title} (${items.length})`, bullets(items), ''] : []);
  const mine = (i) => !person || samePerson(i.owner, person);

  const confirmed = store.clientConfirmations();
  const draftNote = (i) => {
    const open = questions.filter((q) => q.intent === i.id).length;
    const c = confirmationOf(confirmed, i);
    const noSpec = touchesUi(i) && !designsOf(store, i.id).length ? ' · falta spec de interface' : '';
    const word = !c ? '' : c.ok && c.stale ? ` · ${c.by} confirmou em ${c.at.slice(0, 10)}, mas os exemplos mudaram depois: pedir nova confirmação`
      : c.ok ? ` · confirmada por ${c.by} em ${c.at.slice(0, 10)}` : ` · ${c.by} pediu correção em ${c.at.slice(0, 10)}: ${c.correction}`;
    return `${noSpec}${open ? ` · ${open} dúvida(s) aberta(s)` : ''}${word}`;
  };
  const toVerify = by('verifying').filter((i) => !i.approved_by);
  const toAccept = by('verifying').filter((i) => i.approved_by);
  const ready = by('ready').sort((a, b) => order(a) - order(b));
  const rows = weekMetrics(intents);
  const fc = forecast(rows, 4, store.today());
  const ready85 = whenReady(intents, store.queue().ordered, store.today()).items.slice(0, 5);
  const lines = [`# ${person ? `Visão de ${person}` : 'Visão do time'} em ${store.today()}`, ''];

  if (person) {
    const mustVerify = waitingVerification(store, person);
    const todo = [
      ...mustVerify.map((i) => `Verificar ${label(i)} (responsável: ${i.owner}).`),
      ...by('building').filter(mine).map((i) => `Em construção: ${label(i)}, desde ${i.started}.`),
      ...toVerify.filter(mine).map((i) => `Sua mudança ${label(i)} espera a verificação de outra pessoa.`),
      ...questions.filter((q) => samePerson(q.to, person)).map((q) => `Responder ${q.id}: ${q.question}`),
      ...openActions(store, person).map((a) => `Pendência: ${actionLine(a, store.today())}`),
    ];
    lines.push(...section('Para você', todo.length ? todo : ['Nada pendente. Próximo item pronto da fila: ' + (ready[0] ? label(ready[0]) : 'nenhum.')]));
  }
  lines.push(
    ...section('Em construção', by('building').map((i) => `${label(i)} · ${i.owner}, desde ${i.started}`)),
    ...section('Esperando verificação', toVerify.map((i) => `${label(i)} · responsável ${i.owner} · risco ${i.risk}`)),
    ...section('Aprovadas, esperando aceite do cliente', toAccept.map((i) => `${label(i)} · aprovada por ${i.approved_by}`)),
    ...section('Prontas, na ordem da fila', ready.map(label)),
    ...section('Rascunhos', by('draft').map((i) => `${label(i)} · pedido por ${i.requested_by}${draftNote(i)}`)),
    ...section('Bloqueios (último check-in de cada pessoa)', store.latestCheckins().flatMap((c) => (c.blockers ?? []).map((b) => `${c.by}: ${b}${c.help_from ? ` · precisa de ${c.help_from}` : ''} [${c.id}]`))),
    ...section('Pendências abertas', openActions(store).map((a) => actionLine(a, store.today()))),
    ...section('Dúvidas abertas', questions.map((q) => `${q.id} para ${q.to}: ${q.question}${q.intent ? ` (${q.intent})` : ''}`)),
    ...section('Decisões dos últimos registros', store.events({ type: 'decision' }).slice(-5).reverse().map((d) => `${d.at.slice(0, 10)} · ${d.title} · ${d.by} [${d.id}]`)),
  );
  if (toVerify.length) lines.push('Regra: terminar antes de começar. Há item esperando verificação.', '');
  lines.push(fc ? `Previsão: entre ${fc.min} e ${fc.max} itens aceitos por semana (últimas ${fc.weeks}, semanas sem entrega contam 0).` : 'Previsão: ainda não há semana com item aceito.');
  if (ready85.length) lines.push(`Quando fica pronto (85% das simulações Monte Carlo sobre a vazão diária): ${ready85.map((i) => `${i.id} ${i.p85 ? `até ${i.p85.date}` : 'mais de um ano'}`).join(' · ')}.`);
  lines.push('Fontes: intents/, queue.md, log/ (dados do hub).');
  return lines.join('\n');
}

const describe = (i, designs = [], files = []) => [
  `# ${label(i)}`,
  `status: ${i.status} · risco: ${i.risk} · pedido por: ${i.requested_by} · responsável: ${i.owner || '-'} · aprovado por: ${i.approved_by || '-'}`,
  `criada: ${i.created} · iniciada: ${i.started || '-'} · aceita: ${i.accepted || '-'} · recusas: ${i.reopened || 0}`,
  '',
  ...Object.entries(i.sections).map(([name, text]) => `## ${name}\n${text}\n`),
  ...(designs.length || touchesUi(i) ? [`## Spec de interface\n${designs.length ? bullets(designs.map(describeDesign)) : '(mexe na interface, nenhuma spec anexada)'}\n`] : []),
  ...(files.length ? [`## Arquivos anexados\n${bullets(files.map(describeFile))}\n`] : []),
  `Fonte: ${i.file}`,
].join('\n');

/** Creates a draft intent at the end of the queue ("A ordenar"). `extra` goes into the log event. */
export function createDraft(store, { title, requested_by, problem, examples = [], out_of_scope = [], risk = 'low', ui = '', by }, extra = {}) {
  const intent = {
    id: store.nextIntentId(), title, status: 'draft', requested_by, owner: '', approved_by: '', risk: risk || 'low', created: store.today(), started: '', accepted: '', reopened: 0, ...(ui ? { ui } : {}),
    sections: { Problema: problem, 'Exemplos de aceite': numbered(examples), 'Fora do escopo': bullets(out_of_scope) || '- (nada informado)', 'Evidência': '' },
  };
  const file = store.saveIntent(intent);
  const queue = store.queue();
  store.saveQueue({ ...queue, unordered: [...queue.unordered, intent.id] });
  store.append('intent_created', by, { intent: intent.id, title, ...extra });
  return { ...intent, file };
}

export function workTools(store) {
  return [
    {
      name: 'status',
      description: 'Visão completa do que está acontecendo, no lugar do quadro: o que está em construção, esperando verificação, pronto, bloqueado, as dúvidas abertas e a previsão. Com person, traz primeiro o que depende daquela pessoa.',
      inputSchema: schema({ person: str('Nome da pessoa, para a visão individual.') }),
      handler: ({ person }) => statusView(store, person),
    },
    {
      name: 'list_intents',
      description: 'Lista as intenções, opcionalmente por status.',
      inputSchema: schema({ status: str('Filtro de status.', { enum: STATUSES }) }),
      handler: ({ status }) => {
        const rows = store.intents().filter((i) => !status || i.status === status);
        return rows.length ? bullets(rows.map((i) => `${label(i)} · ${i.status} · ${i.owner || 'sem responsável'} · ${i.file}`)) : 'Nenhuma intenção.';
      },
    },
    {
      name: 'get_intent',
      description: 'Texto completo de uma intenção: problema, exemplos de aceite, fora do escopo, evidência, estado e datas.',
      inputSchema: schema({ id: str('Id da intenção, por exemplo I-003.') }, ['id']),
      handler: ({ id }) => { const i = store.intent(id); return describe(i, designsOf(store, i.id), filesOf(store, { intent: i.id })); },
    },
    {
      name: 'create_intent',
      description: 'Cria uma intenção em rascunho e a coloca em "A ordenar" na fila. Use depois de fazer as perguntas à pessoa. As dúvidas para o cliente são abertas com open_question (servidor aigile-memory).',
      actor: 'by',
      inputSchema: schema({
        title: str('Título curto.'),
        requested_by: str('Quem pediu. Para o cliente aceitar pelo canal dele, use o nome com que ele está cadastrado no hub.'),
        problem: str('Quem precisa, por quê, e o que acontece se não for feito.'),
        examples: list('Exemplos de aceite no formato "Dado ..., quando ..., então ...", com valores reais. Inclua um caso de erro.'),
        out_of_scope: list('O que este item não faz.'),
        risk: str('high se toca dinheiro, dados pessoais, permissão, migração de dados ou algo que não se desfaz.', { enum: ['low', 'medium', 'high'] }),
        ui: str('yes se a intenção mexe na interface (tela, fluxo, componente visual): ela precisa de spec de interface (attach_design) antes de ficar pronta. no se não mexe.', { enum: ['yes', 'no'] }),
        by: str('Quem está registrando.'),
      }, ['title', 'requested_by', 'problem', 'examples', 'by']),
      handler: (args) => {
        const intent = createDraft(store, args);
        const warn = args.examples.length > 6 ? ' Atenção: mais de seis exemplos; considere dividir o item.' : '';
        return `Criada ${intent.id} em rascunho (${intent.file}), em "A ordenar".${warn}`;
      },
    },
    {
      name: 'update_intent',
      description: 'Altera o texto de uma intenção: título, problema, exemplos de aceite, fora do escopo, risco ou evidência. Exemplos de aceite não mudam depois que a construção começou, a não ser com reason (fica registrado como decisão).',
      actor: 'by',
      inputSchema: schema({
        id: str('Id da intenção.'), by: str('Quem está alterando.'),
        title: str('Novo título.'), problem: str('Novo texto do problema.'), examples: list('Nova lista de exemplos de aceite.'),
        out_of_scope: list('Nova lista do que fica de fora.'), risk: str('Novo risco.', { enum: ['low', 'medium', 'high'] }),
        ui: str('yes se a intenção mexe na interface (tela, fluxo, componente visual): ela precisa de spec de interface (attach_design) antes de ficar pronta. no se não mexe.', { enum: ['yes', 'no'] }),
        evidence: str('Evidência: teste que cobre cada exemplo, comando, resultado e o que não foi verificado.'),
        reason: str('Motivo da mudança de exemplos depois de iniciada a construção.'),
      }, ['id', 'by']),
      handler: ({ id, by, title, problem, examples, out_of_scope, risk, ui, evidence, reason }) => {
        const intent = store.intent(id);
        if (examples && ['building', 'verifying'].includes(intent.status)) {
          if (!reason) throw new Error('Os exemplos de aceite não mudam durante a construção sem reason. Se o exemplo está errado, registre o motivo.');
          store.append('decision', by, { title: `Exemplos de ${intent.id} alterados na construção`, decision: 'Exemplos de aceite alterados', why: reason, intent: intent.id });
        }
        if (title) intent.title = title;
        if (risk) intent.risk = risk;
        if (ui) intent.ui = ui;
        if (problem) intent.sections.Problema = problem;
        if (examples) intent.sections['Exemplos de aceite'] = numbered(examples);
        if (out_of_scope) intent.sections['Fora do escopo'] = bullets(out_of_scope);
        if (evidence) intent.sections['Evidência'] = withWrittenEvidence(intent.sections['Evidência'], evidence);
        store.saveIntent(intent);
        return `${intent.id} atualizada (${intent.file}).`;
      },
    },
    {
      name: 'set_status',
      description: 'Move uma intenção no laço: draft → ready (confirmada) → building (puxada) → verifying (com evidência). Também verifying → building (achado) e qualquer estado → dropped. Aplica as regras: exemplos e dúvidas antes de ready; terminar antes de começar; evidência antes de verifying. O aceite é do cliente: pelo canal dele (servidor aigile-client) ou na Conversa, registrado por record_client_conversation (aigile-rituals).',
      actor: 'by',
      inputSchema: schema({
        id: str('Id da intenção.'), status: str('Novo status.', { enum: ['ready', 'building', 'verifying', 'dropped'] }), by: str('Quem está movendo; em building vira o responsável.'),
        reason: str('Motivo (obrigatório em dropped).'), override_reason: str('Motivo para começar item novo havendo verificação pendente.'),
        evidence: str('Evidência, ao passar para verifying.'),
        demo: str('Ao passar para verifying: onde e como o cliente pode ver o resultado (endereço de teste e passos).'),
      }, ['id', 'status', 'by']),
      handler: (args) => transition(store, args),
    },
    {
      name: 'attach_design',
      description: 'Anexa a uma intenção uma spec de interface: o link de um frame do Figma (figma.com/design/...?node-id=...), de um protótipo (figma.com/proto/...), de um arquivo do Figma Make (figma.com/make/...) ou de qualquer outro protótipo. Fica no registro com quem anexou e quando, e marca a intenção como de interface (ui: yes).',
      actor: 'by',
      inputSchema: schema({
        id: str('Id da intenção.'), url: str('Link do frame, do protótipo ou do arquivo.'),
        label: str('Nome curto, por exemplo "Tela de cancelamento".'), by: str('Quem está anexando.'),
      }, ['id', 'url', 'by']),
      handler: ({ id, url, label: name, by }) => {
        const intent = store.intent(id);
        if (['accepted', 'dropped'].includes(intent.status)) throw new Error(`${intent.id} está em ${intent.status}; não recebe mais spec.`);
        const ref = parseDesignUrl(url);
        const twin = designsOf(store, intent.id).find((d) => d.url === ref.url);
        if (twin) throw new Error(`Esse link já está anexado a ${intent.id} [${twin.id}].`);
        const e = store.append('design_ref', by, { intent: intent.id, label: String(name ?? '').trim() || 'Spec de interface', ...ref });
        if (!touchesUi(intent)) { intent.ui = 'yes'; store.saveIntent(intent); }
        return `Spec de interface anexada a ${intent.id}: ${describeDesign(e)}`;
      },
    },
    {
      name: 'list_designs',
      description: 'Specs de interface de uma intenção (links do Figma e protótipos), com quem anexou e quando.',
      inputSchema: schema({ id: str('Id da intenção.') }, ['id']),
      handler: ({ id }) => {
        const intent = store.intent(id);
        const designs = designsOf(store, intent.id);
        return designs.length ? bullets(designs.map(describeDesign)) : `${intent.id} não tem spec de interface${touchesUi(intent) ? ' e mexe na interface: anexe uma com attach_design' : ''}.`;
      },
    },
    {
      name: 'remove_design',
      description: 'Retira uma spec de interface anexada por engano ou substituída. O registro original continua no histórico; a retirada também fica registrada, com o motivo.',
      actor: 'by',
      inputSchema: schema({ id: str('Id da intenção.'), design: str('Id do registro da spec (aparece entre colchetes em list_designs).'), reason: str('Motivo.'), by: str('Quem está retirando.') }, ['id', 'design', 'reason', 'by']),
      handler: ({ id, design, reason, by }) => {
        const intent = store.intent(id);
        const found = designsOf(store, intent.id).find((d) => d.id === design);
        if (!found) throw new Error(`${intent.id} não tem spec ativa com id ${design}.`);
        store.append('design_ref_removed', by, { intent: intent.id, design, url: found.url, reason });
        return `Spec ${design} retirada de ${intent.id}.`;
      },
    },
    {
      name: 'list_files',
      description: 'Arquivos anexados a uma intenção ou a uma reunião (prints, documentos, slides, gravações), com quem anexou, quando, tipo e tamanho. Anexar exige enviar o arquivo: a pessoa faz isso na página da intenção ou da reunião no hub.',
      inputSchema: schema({ intent: str('Id da intenção, por exemplo I-003.'), meeting: str('Id da reunião, por exemplo M-002.') }),
      handler: ({ intent, meeting }) => {
        if (!intent && !meeting) throw new Error('Informe a intenção (intent) ou a reunião (meeting).');
        const target = intent ? { intent: store.intent(intent).id } : { meeting: String(meeting).trim().toUpperCase() };
        const files = filesOf(store, target);
        const name = target.intent ?? target.meeting;
        return files.length ? bullets(files.map(describeFile)) : `${name} não tem arquivo anexado.`;
      },
    },
    {
      name: 'remove_file',
      description: 'Retira um arquivo anexado por engano ou substituído. O registro de quem anexou continua no histórico; a retirada também fica registrada, com o motivo.',
      actor: 'by',
      inputSchema: schema({ file: str('Id do registro do arquivo (aparece entre colchetes em list_files).'), reason: str('Motivo.'), by: str('Quem está retirando.') }, ['file', 'reason', 'by']),
      handler: ({ file, reason, by }) => {
        const found = fileById(store, file);
        if (!found) throw new Error(`Nenhum arquivo ativo com id ${file}.`);
        if (!String(reason ?? '').trim()) throw new Error('Informe o motivo da retirada.');
        const target = found.intent ? { intent: found.intent } : { meeting: found.meeting };
        store.append('file_removed', by, { file: found.id, ...target, name: found.name, reason });
        return `Arquivo ${found.name} [${found.id}] retirado de ${target.intent ?? target.meeting}.`;
      },
    },
    {
      name: 'approve',
      description: 'Registra a aprovação humana de uma mudança em verificação. O aprovador é uma pessoa, diferente do responsável. Só chame quando a própria pessoa pedir, com o nome dela.',
      actor: 'approver',
      inputSchema: schema({ id: str('Id da intenção.'), approver: str('Nome da pessoa que leu e aprova.') }, ['id', 'approver']),
      handler: ({ id, approver }) => {
        const intent = store.intent(id);
        if (intent.status !== 'verifying') throw new Error(`${intent.id} está em ${intent.status}; só se aprova o que está em verifying.`);
        if (samePerson(intent.owner, approver)) throw new Error('O responsável não aprova o próprio trabalho. Outra pessoa precisa aprovar.');
        intent.approved_by = approver;
        store.saveIntent(intent);
        store.append('approval', approver, { intent: intent.id, owner: intent.owner, risk: intent.risk });
        return `${intent.id} aprovada por ${approver}. Falta o aceite de ${intent.requested_by}, pelo canal do cliente ou na próxima Conversa.`;
      },
    },
    {
      name: 'reorder_queue',
      description: 'Grava a ordem da Fila de intenções. Quem decide a ordem é o Dono da intenção; só chame a pedido dele.',
      actor: 'by',
      inputSchema: schema({ ids: list('Ids na nova ordem, do mais valioso para o menos.'), by: str('Dono da intenção.'), why: str('Motivo da ordem.') }, ['ids', 'by']),
      handler: ({ ids, by, why }) => {
        const queue = store.queue();
        const all = [...queue.ordered, ...queue.unordered];
        const unknown = ids.filter((id) => !all.includes(id));
        if (unknown.length) throw new Error(`Ids fora da fila: ${unknown.join(', ')}.`);
        store.saveQueue({ ordered: [...ids, ...queue.ordered.filter((id) => !ids.includes(id))], unordered: queue.unordered.filter((id) => !ids.includes(id)) });
        store.append('decision', by, { title: 'Fila reordenada', decision: ids.join(' > '), why: why ?? '' });
        return `Fila gravada: ${store.queue().ordered.join(', ')}.`;
      },
    },
  ];
}
