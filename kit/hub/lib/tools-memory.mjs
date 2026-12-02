// aigile-memory: decisions, questions and the history of the team. Every decision feeds it,
// and every answer points to the record it came from. Meetings outside the rites enter here too
// (lib/meetings.mjs): the record, the transcript when there is one, and what the meeting produced.
import { actionLine, actions, countsLine, excerpt, MEETING_KINDS, meetingById, meetingLine, meetings, nextMeetingId, outputsOf, quoted, TRANSCRIPT_LIMIT } from './meetings.mjs';
import { list, schema, str } from './rpc.mjs';
import { samePerson, slug } from './store.mjs';
import { createDraft } from './tools-work.mjs';

const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const eventLine = (e) => {
  const day = e.at.slice(0, 10);
  switch (e.type) {
    case 'decision': return `${day} · decisão · ${e.title}: ${e.decision}${e.why ? ` (porque ${e.why})` : ''} · ${e.by}`;
    case 'question': return `${day} · dúvida para ${e.to} · ${e.question} · ${e.by}`;
    case 'answer': return `${day} · resposta a ${e.question} · ${e.answer} · ${e.by}`;
    case 'checkin': return `${day} · check-in · fez: ${e.did}; vai fazer: ${e.next}${e.blockers?.length ? `; bloqueios: ${e.blockers.join('; ')}` : ''} · ${e.by}`;
    case 'approval': return `${day} · aprovação · ${e.intent} (responsável ${e.owner}) · ${e.by}`;
    case 'harness_change': return `${day} · mudança no harness · ${e.change} (métrica: ${e.metric}) · ${e.by}`;
    case 'client_confirmation': return `${day} · ${e.ok ? 'confirmação' : 'correção'} do cliente em ${e.intent}${e.correction ? `: ${e.correction}` : ''} · ${e.by}`;
    case 'client_decision': return `${day} · cliente ${e.result === 'accepted' ? 'aceitou' : 'recusou'} ${e.intent}${e.reason ? `: ${e.reason}` : ''} · ${e.by}`;
    case 'meeting': return `${day} · reunião ${e.meeting} (${MEETING_KINDS[e.kind] ?? e.kind}) · ${e.title} · participantes: ${(e.participants ?? []).join(', ')} · ${e.summary} · registrada por ${e.by}`;
    case 'action': return `${day} · pendência de ${e.owner} · ${e.what}${e.due ? ` (até ${e.due})` : ''}${e.meeting ? ` · reunião ${e.meeting}` : ''} · ${e.by}`;
    case 'action_done': return `${day} · pendência feita · ${e.what}${e.note ? `: ${e.note}` : ''} · ${e.by}`;
    case 'client_conversation': return `${day} · conversa com o cliente · aceitos: ${(e.accepted ?? []).join(', ') || '-'}; recusados: ${(e.rejected ?? []).join(', ') || '-'} · ${e.by}`;
    default: return `${day} · ${e.type}${e.intent ? ` · ${e.intent}` : ''}${e.title ? ` · ${e.title}` : ''} · ${e.by}`;
  }
};

const obj = (description, properties, required) => ({ type: 'object', description, properties, required, additionalProperties: false });
const QUOTE = str('Trecho da transcrição que sustenta este item, copiado como está no texto.');
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(s));
const DRAFT_NOTE = 'As intenções entraram em rascunho: faltam os exemplos de aceite e a confirmação (roteiro intent).';

/** What a meeting produces, as tool arguments (record_meeting and add_meeting_outputs). */
const OUTPUT_FIELDS = {
  decisions: list('Decisões tomadas na reunião.', obj('Uma decisão.', {
    title: str('Assunto.'), decision: str('O que foi decidido.'), why: str('O motivo dito na reunião.'),
    decided_by: str('A pessoa que decidiu; precisa estar entre os participantes.'), intent: str('Id da intenção relacionada.'), quote: QUOTE,
  }, ['title', 'decision', 'why', 'decided_by'])),
  questions: list('Dúvidas que ficaram sem resposta.', obj('Uma dúvida.', {
    question: str('A pergunta, em linguagem de negócio.'), to: str('Para quem: "cliente" ou o nome de uma pessoa.'),
    options: list('Opções de resposta levantadas na reunião.'), intent: str('Id da intenção relacionada.'), quote: QUOTE,
  }, ['question', 'to'])),
  actions: list('Pendências: o que alguém ficou de fazer.', obj('Uma pendência.', {
    what: str('O que ficou de ser feito.'), owner: str('Quem ficou de fazer.'), due: str('Até quando (AAAA-MM-DD), se foi dito.'),
    intent: str('Id da intenção relacionada.'), quote: QUOTE,
  }, ['what', 'owner'])),
  intents: list('Pedidos novos que surgiram. Entram como intenções em rascunho, em "A ordenar"; exemplos de aceite e confirmação seguem o roteiro intent.', obj('Um pedido.', {
    title: str('Título curto.'), requested_by: str('Quem pediu.'), problem: str('Quem precisa, por quê, e o que acontece se não for feito.'),
    examples: list('Exemplos de aceite que foram ditos na reunião, se houve.'), risk: str('Risco.', { enum: ['low', 'medium', 'high'] }),
    ui: str('yes se mexe na interface.', { enum: ['yes', 'no'] }), quote: QUOTE,
  }, ['title', 'requested_by', 'problem'])),
};

/** Meetings outside the rites: the record, the outputs and the pending actions. */
function meetingTools(store) {
  /** Refuses (before anything is written) what breaks the rules of a meeting's outputs. */
  const checkOutputs = ({ people, text, decisions, questions, pending, intents }, refuse) => {
    const present = (name) => people.some((p) => samePerson(p, name));
    const need = (item, fields, what) => { for (const f of fields) if (!String(item?.[f] ?? '').trim()) refuse(`${what} sem o campo ${f}.`); };
    const all = [
      ...decisions.map((d) => { need(d, ['title', 'decision', 'why', 'decided_by'], 'decisão'); return [d, `da decisão "${d.title}"`]; }),
      ...questions.map((q) => { need(q, ['question', 'to'], 'dúvida'); return [q, `da dúvida "${q.question}"`]; }),
      ...pending.map((a) => { need(a, ['what', 'owner'], 'pendência'); return [a, `da pendência "${a.what}"`]; }),
      ...intents.map((i) => { need(i, ['title', 'requested_by', 'problem'], 'intenção'); return [i, `da intenção "${i.title}"`]; }),
    ];
    for (const d of decisions) {
      if (!present(d.decided_by)) refuse(`a decisão "${d.title}" tem como autor ${d.decided_by}, que não está entre os participantes. Quem decide é uma pessoa que estava na reunião.`);
      if (text && !String(d.quote ?? '').trim()) refuse(`a decisão "${d.title}" veio sem o trecho da transcrição (quote) em que foi tomada.`);
    }
    for (const [item, what] of all) {
      if (item.quote && text && !quoted(text, item.quote)) refuse(`o trecho ${what} não aparece na transcrição. Copie o trecho como está no texto, com pelo menos algumas palavras; não parafraseie.`);
      if (item.intent) store.intent(item.intent);
    }
    for (const a of pending) if (a.due && !isDay(a.due)) refuse(`a pendência "${a.what}" tem prazo inválido: ${a.due}. Use AAAA-MM-DD.`);
  };

  /** Records the outputs of a meeting, each linked to it. Returns one line per output. */
  const writeOutputs = (meeting, recorded_by, { decisions, questions, pending, intents }) => {
    // Outputs recorded for someone else say who typed them, also when the store is not scoped to a caller.
    const relay = (author) => (samePerson(author, recorded_by) ? {} : { recorded_by });
    const link = ({ intent, quote }) => ({ ...(intent ? { intent } : {}), ...(quote ? { quote: String(quote).trim() } : {}), meeting });
    const made = [];
    for (const d of decisions) made.push(`decisão "${d.title}" [${store.append('decision', d.decided_by, { title: d.title, decision: d.decision, why: d.why, ...relay(d.decided_by), ...link(d) }).id}]`);
    for (const q of questions) made.push(`dúvida para ${q.to} [${store.append('question', recorded_by, { question: q.question, to: q.to, ...(q.options?.length ? { options: q.options } : {}), ...link(q) }).id}]`);
    for (const a of pending) made.push(`pendência de ${a.owner} [${store.append('action', recorded_by, { what: a.what, owner: a.owner, ...(a.due ? { due: a.due } : {}), ...link(a) }).id}]`);
    for (const i of intents) made.push(`intenção ${createDraft(store, { ...i, by: recorded_by }, link({ quote: i.quote })).id} "${i.title}" em rascunho`);
    return made;
  };

  const describeMeeting = (m, withTranscript) => {
    const out = outputsOf(store, m.meeting);
    const block = (title, items) => (items.length ? [`## ${title} (${items.length})`, ...items.map((x) => `- ${x}`), ''] : []);
    const cite = (e) => (e.quote ? `\n  trecho: "${e.quote}"` : '');
    return [
      `# ${m.meeting} ${m.title}`,
      `${m.held_on} · ${MEETING_KINDS[m.kind] ?? m.kind} · participantes: ${m.participants.join(', ')} · registrada por ${m.by} em ${m.at.slice(0, 10)}`,
      '',
      `Resumo: ${m.summary}`,
      '',
      ...block('Decisões', out.decisions.map((d) => `${d.title}: ${d.decision}${d.why ? ` (porque ${d.why})` : ''} · decidido por ${d.by}${d.intent ? ` · ${d.intent}` : ''} [${d.id}]${cite(d)}`)),
      ...block('Dúvidas', out.questions.map((q) => `para ${q.to}: ${q.question} · ${q.answer ? `respondida por ${q.answer.by}: ${q.answer.answer}` : 'aberta'} [${q.id}]${cite(q)}`)),
      ...block('Pendências', out.actions.map((a) => `${actionLine({ ...a, meeting: '' }, store.today())} · ${a.done ? 'feita' : 'aberta'}${cite(a)}`)),
      ...block('Intenções', out.intents.map((i) => `${i.id} ${i.title} · ${i.status} · pedido por ${i.requested_by}`)),
      m.transcript
        ? (withTranscript ? `## Transcrição${m.transcript_source ? ` (origem: ${m.transcript_source})` : ''}\n${m.transcript}\n` : `Transcrição guardada: ${m.transcript.length} caracteres${m.transcript_source ? `, origem: ${m.transcript_source}` : ''}. Para ler o texto, chame get_meeting com transcript: "yes".`)
        : 'Sem transcrição: o registro veio do relato de quem participou.',
      `Fonte: ${m.ref} [${m.id}]`,
    ].join('\n');
  };

  return [
    {
      name: 'record_meeting',
      description: 'Registra uma reunião fora dos ritos (presencial ou online) e o que saiu dela: decisões, dúvidas, pendências e intenções em rascunho. Aceita a transcrição da reunião (o texto que um gravador ou uma IA produziu), que fica guardada como fonte. Antes de chamar, mostre à pessoa a lista do que você extraiu e espere ela confirmar ou corrigir: você propõe, ela decide o que entra. Com transcrição, cada decisão leva o trecho (quote) em que foi tomada, copiado do texto; um trecho que não está na transcrição é recusado. Quem decide é sempre uma pessoa que estava na reunião.',
      actor: 'recorded_by',
      inputSchema: schema({
        title: str('Assunto da reunião, em poucas palavras.'),
        date: str('Dia em que aconteceu (AAAA-MM-DD). Padrão: hoje.'),
        kind: str('in_person (presencial) ou online.', { enum: Object.keys(MEETING_KINDS) }),
        participants: list('Nome de cada pessoa que participou, do time e de fora dele.'),
        summary: str('O que foi discutido, em duas a cinco frases: o contexto que alguém que não estava precisa ter.'),
        transcript: str('O texto do que foi dito, como o gravador entregou. Opcional: sem ele, o registro vem do relato de quem participou.'),
        transcript_source: str('De onde veio a transcrição (por exemplo, "transcrição automática do Meet").'),
        ...OUTPUT_FIELDS,
        recorded_by: str('Quem está registrando.'),
      }, ['title', 'kind', 'participants', 'summary', 'recorded_by']),
      handler: ({ title, date, kind, participants, summary, transcript = '', transcript_source = '', decisions = [], questions = [], actions: pending = [], intents = [], recorded_by }) => {
        const refuse = (why) => { throw new Error(`Reunião não registrada: ${why}`); };
        const day = date || store.today();
        if (!isDay(day)) refuse(`data inválida: ${day}. Use AAAA-MM-DD.`);
        if (day > store.today()) refuse(`a data ${day} está no futuro. Registre a reunião depois que ela acontecer.`);
        if (!MEETING_KINDS[kind]) refuse(`kind deve ser ${Object.keys(MEETING_KINDS).join(' ou ')}.`);
        const people = [...new Set((participants ?? []).map((p) => String(p).trim()).filter(Boolean))];
        if (people.length < 2) refuse('informe pelo menos duas pessoas que participaram.');
        const text = String(transcript).trim();
        if (text.length > TRANSCRIPT_LIMIT) refuse(`a transcrição tem ${text.length} caracteres; o limite é ${TRANSCRIPT_LIMIT}. Registre a reunião em partes.`);
        const twin = meetings(store).find((m) => m.held_on === day && slug(m.title) === slug(title));
        if (twin) refuse(`já existe a reunião ${twin.meeting} "${twin.title}" em ${day}. Se é outra reunião, dê outro título.`);

        const outputs = { decisions, questions, pending, intents };
        checkOutputs({ people, text, ...outputs }, refuse);
        const meeting = nextMeetingId(store);
        const record = store.append('meeting', recorded_by, { meeting, title, held_on: day, kind, participants: people, summary, ...(text ? { transcript: text, transcript_source } : {}) });
        const made = writeOutputs(meeting, recorded_by, outputs);
        return [
          `Reunião ${meeting} registrada [${record.id}]${text ? `, com a transcrição (${text.length} caracteres)` : ', sem transcrição'}.`,
          made.length ? `Saídas:\n${made.map((x) => `- ${x}`).join('\n')}` : `Nenhuma saída registrada: só o resumo${text ? ' e a transcrição entraram' : ' entrou'} na memória. Para acrescentar saídas depois, use add_meeting_outputs.`,
          intents.length ? DRAFT_NOTE : '',
        ].filter(Boolean).join('\n');
      },
    },
    {
      name: 'add_meeting_outputs',
      description: 'Acrescenta saídas a uma reunião já registrada: decisões, dúvidas, pendências e intenções em rascunho. Use quando a reunião entrou só com o resumo e a transcrição, e as saídas são extraídas depois: leia o texto com get_meeting (transcript: "yes"), mostre à pessoa o que você extraiu e espere ela confirmar. Valem as mesmas regras de record_meeting, contra a transcrição e os participantes guardados.',
      actor: 'recorded_by',
      inputSchema: schema({ meeting: str('Id da reunião, por exemplo M-002.'), ...OUTPUT_FIELDS, recorded_by: str('Quem está registrando.') }, ['meeting', 'recorded_by']),
      handler: ({ meeting: id, decisions = [], questions = [], actions: pending = [], intents = [], recorded_by }) => {
        const m = meetingById(store, id);
        const refuse = (why) => { throw new Error(`Saídas não registradas em ${m.meeting}: ${why}`); };
        const outputs = { decisions, questions, pending, intents };
        if (!Object.values(outputs).some((list) => list.length)) refuse('informe ao menos uma decisão, dúvida, pendência ou intenção.');
        checkOutputs({ people: m.participants, text: m.transcript ?? '', ...outputs }, refuse);
        const made = writeOutputs(m.meeting, recorded_by, outputs);
        return [`Saídas acrescentadas à reunião ${m.meeting}:\n${made.map((x) => `- ${x}`).join('\n')}`, intents.length ? DRAFT_NOTE : ''].filter(Boolean).join('\n');
      },
    },
    {
      name: 'list_meetings',
      description: 'Reuniões fora dos ritos registradas no hub, da mais recente para a mais antiga, com o que cada uma produziu.',
      inputSchema: schema({ since: str('A partir desta data (AAAA-MM-DD).'), person: str('Só as reuniões em que esta pessoa participou.') }),
      handler: ({ since, person }) => {
        const rows = meetings(store).filter((m) => (!since || m.held_on >= since) && (!person || m.participants.some((p) => samePerson(p, person)))).reverse();
        return rows.length ? rows.map((m) => `- ${meetingLine(m)}\n  ${countsLine(outputsOf(store, m.meeting))}${m.transcript ? ' · com transcrição' : ''} [${m.id}]`).join('\n') : 'Nenhuma reunião registrada.';
      },
    },
    {
      name: 'get_meeting',
      description: 'Uma reunião registrada: quando, quem participou, o resumo e as saídas (decisões, dúvidas, pendências e intenções) com o estado de cada uma hoje. Com transcript: "yes", traz também o texto da transcrição.',
      inputSchema: schema({ id: str('Id da reunião, por exemplo M-002.'), transcript: str('yes para incluir o texto da transcrição.', { enum: ['yes', 'no'] }) }, ['id']),
      handler: ({ id, transcript }) => describeMeeting(meetingById(store, id), transcript === 'yes'),
    },
    {
      name: 'close_action',
      description: 'Marca uma pendência como feita. Só chame quando a pessoa disser que fez; o registro guarda quem fechou e quando.',
      actor: 'by',
      inputSchema: schema({ id: str('Id da pendência (aparece entre colchetes em status e get_meeting).'), by: str('Quem está fechando.'), note: str('O que foi feito, em uma frase.') }, ['id', 'by']),
      handler: ({ id, by, note }) => {
        const action = actions(store).find((a) => a.id === id);
        if (!action) throw new Error(`Pendência não encontrada: ${id}.`);
        if (action.done) throw new Error(`A pendência ${id} já foi fechada por ${action.done.by} em ${action.done.at.slice(0, 10)}.`);
        const e = store.append('action_done', by, { action: action.id, what: action.what, owner: action.owner, ...(action.meeting ? { meeting: action.meeting } : {}), ...(note ? { note } : {}) });
        return `Pendência fechada [${e.id}]: ${action.what}.`;
      },
    },
  ];
}

export function memoryTools(store) {
  return [
    {
      name: 'record_decision',
      description: 'Registra uma decisão do time no histórico: o que foi decidido, por quê e por quem. Use sempre que uma decisão for tomada em conversa, para ela não se perder.',
      inputSchema: schema({
        title: str('Assunto da decisão, em poucas palavras.'), decision: str('O que foi decidido.'), why: str('O motivo.'),
        decided_by: str('A pessoa que decidiu. Nunca um agente de IA.'), intent: str('Id da intenção relacionada.'), alternatives: list('Opções que foram descartadas.'),
      }, ['title', 'decision', 'why', 'decided_by']),
      handler: ({ decided_by, ...data }) => {
        const e = store.append('decision', decided_by, data);
        return `Decisão registrada [${e.id}] em ${`log/${e.id.slice(0, 10)}-${slug(decided_by)}.jsonl`}.`;
      },
    },
    {
      name: 'open_question',
      description: 'Abre uma dúvida para o cliente ou para uma pessoa do time, com opções de resposta. Dúvida aberta em uma intenção impede que ela fique pronta. O cliente responde pelo canal dele (servidor aigile-client) ou na Conversa.',
      actor: 'asked_by',
      inputSchema: schema({
        question: str('A pergunta, em linguagem de negócio.'), to: str('Para quem: "cliente" ou o nome de uma pessoa.'), asked_by: str('Quem pergunta.'),
        options: list('De duas a quatro opções de resposta, com a consequência de cada uma.'), intent: str('Id da intenção relacionada.'),
      }, ['question', 'to', 'asked_by']),
      handler: ({ asked_by, ...data }) => `Dúvida aberta [${store.append('question', asked_by, data).id}].`,
    },
    {
      name: 'answer_question',
      description: 'Registra a resposta de uma dúvida aberta. A resposta vem de uma pessoa (o cliente ou alguém do time); não invente.',
      inputSchema: schema({ question_id: str('Id da dúvida.'), answer: str('A resposta dada.'), answered_by: str('Quem respondeu.') }, ['question_id', 'answer', 'answered_by']),
      handler: ({ question_id, answer, answered_by }) => {
        const q = store.openQuestions().find((x) => x.id === question_id);
        if (!q) throw new Error(`Dúvida aberta não encontrada: ${question_id}.`);
        const e = store.append('answer', answered_by, { question: q.id, answer, intent: q.intent, asked: q.question });
        return `Resposta registrada [${e.id}]${q.intent ? ` para ${q.intent}` : ''}.`;
      },
    },
    {
      name: 'search',
      description: 'Procura no histórico do time: decisões, dúvidas, respostas, check-ins, intenções e harness. Use para responder "por que fizemos assim?", "o que o cliente disse sobre X?" ou "quem decidiu Y?". Cada resultado traz o registro de origem; cite-o na resposta.',
      inputSchema: schema({ query: str('Palavras a procurar.'), since: str('Só registros a partir desta data (AAAA-MM-DD).') }, ['query']),
      handler: ({ query, since }) => {
        const words = fold(query).split(/\s+/).filter((w) => w.length > 2);
        if (!words.length) throw new Error('Informe ao menos uma palavra com três letras ou mais.');
        const score = (text) => { const t = fold(text); return words.filter((w) => t.includes(w)).length; };
        const hits = [
          ...store.events({ since }).map((e) => ({ n: score(JSON.stringify(e)), at: e.at, text: `${eventLine(e)}${e.transcript && score(e.transcript) ? `\n  trecho da transcrição: "${excerpt(e.transcript, words)}"` : ''}`, ref: `${e.ref} [${e.id}]` })),
          ...store.intents().map((i) => ({ n: score(`${i.title} ${Object.values(i.sections).join(' ')}`), at: i.created, text: `intenção ${i.id} ${i.title} (${i.status})`, ref: i.file })),
          ...store.harness().split(/\r?\n/).filter((l) => l.startsWith('|')).map((l) => ({ n: score(l), at: '', text: `harness: ${l.replace(/\s*\|\s*/g, ' · ').trim()}`, ref: 'harness.md' })),
        ].filter((h) => h.n > 0).sort((a, b) => b.n - a.n || b.at.localeCompare(a.at)).slice(0, 12);
        return hits.length ? hits.map((h) => `- ${h.text}\n  fonte: ${h.ref}`).join('\n') : 'Nada encontrado. Não há registro sobre isso; não suponha uma resposta.';
      },
    },
    {
      name: 'get_harness',
      description: 'O harness do time: o mapa, as regras de ouro e as mudanças em aberto. Leia antes de construir ou verificar; as regras de ouro valem para todo trabalho feito com IA.',
      inputSchema: schema({}),
      handler: () => store.harness() || 'O harness ainda está vazio.',
    },
    {
      name: 'timeline',
      description: 'Histórico em ordem de tempo, de uma intenção, de uma pessoa ou de um período.',
      inputSchema: schema({ intent: str('Id da intenção.'), person: str('Nome da pessoa.'), since: str('A partir desta data (AAAA-MM-DD).') }),
      handler: ({ intent, person, since }) => {
        const rows = store.events({ since }).filter((e) => (!intent || e.intent === intent) && (!person || slug(e.by) === slug(person)));
        return rows.length ? rows.map((e) => `- ${eventLine(e)} [${e.id}]`).join('\n') : 'Nenhum registro.';
      },
    },
    ...meetingTools(store),
  ];
}
