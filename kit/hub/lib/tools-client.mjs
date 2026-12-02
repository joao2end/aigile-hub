// aigile-client: the client channel. The client talks to the AI directly, between Conversations:
// answers questions, confirms the acceptance examples of a request, accepts or refuses a
// delivery, asks for something new and follows their own requests. The client sees the business
// text of the intents and their own exchanges, never the team's internal history, and never
// changes the order of the queue.
import { forecast, weekMetrics } from '../tools/flow-metrics.mjs';
import { isClient } from './config.mjs';
import { list, schema, str } from './rpc.mjs';
import { confirmationOf, examplesKey, isConfirmed, listItems, samePerson, slug } from './store.mjs';
import { transition } from './tools-work.mjs';

const bullets = (xs) => xs.map((x) => `- ${x}`).join('\n');
const numbered = (xs) => xs.map((x, i) => `${i + 1}. ${x}`).join('\n');
const label = (i) => `${i.id} ${i.title}`;
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const CHANNEL = { channel: 'client' };

export function clientTools(store, { config } = {}) {
  const queue = () => store.queue().ordered;
  const forClient = (q) => slug(q.to) === 'cliente' || isClient(config, q.to);
  const mine = (i, by) => samePerson(i.requested_by, by) || slug(i.requested_by) === 'cliente';
  const guard = (by) => {
    if (config?.people?.length && !isClient(config, by)) throw new Error(`${by} não está cadastrado como cliente neste hub.`);
  };
  const own = (id, by, verb) => {
    const intent = store.intent(id);
    if (!mine(intent, by)) throw new Error(`${intent.id} foi pedido por ${intent.requested_by}; quem ${verb} é quem pediu.`);
    return intent;
  };

  /** The state of an item in the client's words. */
  const stateOf = (i) => {
    switch (i.status) {
      case 'draft': return isConfirmed(store.clientConfirmations(), i) ? 'exemplos confirmados, esperando o time pôr na fila' : 'em preparação: falta confirmar os exemplos';
      case 'ready': { const n = queue().indexOf(i.id); return n < 0 ? 'confirmado, esperando entrar na ordem da fila' : `na fila, posição ${n + 1}`; }
      case 'building': return `em construção desde ${i.started}`;
      case 'verifying': return i.approved_by ? 'pronto para você ver e aceitar' : 'construído, em verificação pelo time';
      case 'accepted': return `entregue e aceito em ${i.accepted}`;
      default: return 'não será feito';
    }
  };

  const describe = (i) => [
    `### ${label(i)} · ${stateOf(i)}`,
    i.sections.Problema ?? '',
    'Exemplos de aceite:',
    i.sections['Exemplos de aceite'] || '(ainda sem exemplos)',
    i.sections['Fora do escopo'] ? `Fora do escopo:\n${i.sections['Fora do escopo']}` : '',
    i.sections['Como ver'] ? `Como ver: ${i.sections['Como ver']}` : '',
  ].filter(Boolean).join('\n');

  return [
    {
      name: 'my_panel',
      description: 'O que espera pelo cliente e como estão os pedidos dele: dúvidas a responder, pedidos com exemplos a confirmar, entregas a ver e aceitar, e o estado de cada pedido. Comece por aqui em toda conversa com o cliente.',
      actor: 'by',
      inputSchema: schema({ by: str('Nome do cliente.') }, ['by']),
      handler: ({ by }) => {
        guard(by);
        const intents = store.intents().filter((i) => mine(i, by));
        const confirmed = store.clientConfirmations();
        const questions = store.openQuestions().filter((q) => slug(q.to) === 'cliente' || samePerson(q.to, by));
        const toConfirm = intents.filter((i) => i.status === 'draft' && listItems(i.sections['Exemplos de aceite']).length >= 2 && !isConfirmed(confirmed, i));
        const note = (i) => {
          const c = confirmationOf(confirmed, i);
          if (!c) return '';
          if (c.ok) return `\nVocê confirmou em ${c.at.slice(0, 10)}, mas os exemplos mudaram depois disso. Confira a versão nova.`;
          return `\nVocê pediu correção em ${c.at.slice(0, 10)}: ${c.correction}. Confira se o texto já mudou.`;
        };
        const toAccept = intents.filter((i) => i.status === 'verifying' && i.approved_by);
        const fc = forecast(weekMetrics(store.intents()), 4, store.today());
        const out = [`# Painel de ${by} em ${store.today()}`, ''];
        out.push(`## Dúvidas do time para você (${questions.length})`, questions.length ? bullets(questions.map((q) => `${q.id}${q.intent ? ` (${q.intent})` : ''}: ${q.question}${q.options?.length ? ` Opções: ${q.options.join(' | ')}` : ''}`)) : 'Nenhuma.', '');
        out.push(`## Pedidos para confirmar (${toConfirm.length})`, toConfirm.length ? toConfirm.map((i) => `${describe(i)}${note(i)}`).join('\n\n') : 'Nenhum.', '');
        out.push(`## Entregas para ver e aceitar (${toAccept.length})`, toAccept.length ? toAccept.map(describe).join('\n\n') : 'Nenhuma.', '');
        out.push(`## Seus pedidos (${intents.length})`, intents.length ? bullets(intents.map((i) => `${label(i)} · ${stateOf(i)}`)) : 'Nenhum pedido ainda.', '');
        out.push(fc ? `Ritmo do time: entre ${fc.min} e ${fc.max} itens aceitos por semana (últimas ${fc.weeks}). Isto é um ritmo observado, não uma promessa de prazo.` : 'Ainda não há ritmo medido: nenhum item foi aceito.');
        return out.join('\n');
      },
    },
    {
      name: 'answer',
      description: 'Registra a resposta do cliente a uma dúvida do time. Registre o que o cliente disse, com as palavras dele; se ele não souber, não registre.',
      actor: 'by',
      inputSchema: schema({ question_id: str('Id da dúvida.'), answer: str('A resposta do cliente.'), by: str('Nome do cliente.') }, ['question_id', 'answer', 'by']),
      handler: ({ question_id, answer, by }) => {
        guard(by);
        const q = store.openQuestions().find((x) => x.id === question_id && forClient(x));
        if (!q) throw new Error(`Dúvida aberta para o cliente não encontrada: ${question_id}.`);
        const e = store.append('answer', by, { question: q.id, answer, intent: q.intent, asked: q.question, ...CHANNEL });
        return `Resposta registrada [${e.id}]. ${q.by} recebe a resposta no próximo check-in.`;
      },
    },
    {
      name: 'confirm_request',
      description: 'O cliente confirma que os exemplos de aceite de um pedido dizem o que ele quer, ou aponta o que está errado. Só chame quando o cliente disser isso de forma explícita. A confirmação não põe o item na fila: quem faz isso é o Dono da intenção.',
      actor: 'by',
      inputSchema: schema({
        id: str('Id do pedido.'), ok: { type: 'boolean', description: 'true se os exemplos estão certos; false se algo precisa mudar.' },
        correction: str('O que está errado ou faltando, nas palavras do cliente (obrigatório quando ok é false).'), by: str('Nome do cliente.'),
      }, ['id', 'ok', 'by']),
      handler: ({ id, ok, correction, by }) => {
        guard(by);
        const intent = own(id, by, 'confirma');
        if (intent.status !== 'draft') throw new Error(`${intent.id} já saiu da preparação (${stateOf(intent)}). Para mudar o pedido agora, fale com o time.`);
        if (!ok && !correction) throw new Error('Diga o que está errado ou faltando (correction).');
        const before = confirmationOf(store.clientConfirmations(), intent);
        if (ok && before?.ok && !before.stale) return `${intent.id} já estava confirmado (${before.at.slice(0, 10)}) e os exemplos não mudaram desde então. Nada a registrar.`;
        if (!ok) {
          intent.sections['Correções do cliente'] = [intent.sections['Correções do cliente'], `- ${store.today()} · ${by}: ${correction}`].filter(Boolean).join('\n');
          store.saveIntent(intent);
        }
        const e = store.append('client_confirmation', by, { intent: intent.id, ok, correction: ok ? undefined : correction, examples: examplesKey(intent), ...CHANNEL });
        return ok ? `Confirmação registrada [${e.id}]. O time põe ${intent.id} na fila.` : `Correção registrada [${e.id}]. O time ajusta os exemplos de ${intent.id} e pede nova confirmação.`;
      },
    },
    {
      name: 'accept_delivery',
      description: 'O cliente aceita uma entrega depois de ver que ela faz o que os exemplos de aceite dizem. Só chame quando o cliente disser de forma explícita que aceita. Só quem pediu o item aceita, e só depois da aprovação do time.',
      actor: 'by',
      inputSchema: schema({ id: str('Id do item.'), by: str('Nome do cliente.') }, ['id', 'by']),
      handler: ({ id, by }) => {
        guard(by);
        const intent = own(id, by, 'aceita');
        const line = transition(store, { id: intent.id, status: 'accepted', by });
        store.append('client_decision', by, { intent: intent.id, result: 'accepted', ...CHANNEL });
        return `${line}\nAceite registrado.`;
      },
    },
    {
      name: 'reject_delivery',
      description: 'O cliente recusa uma entrega e explica por quê. O item volta para o time com a explicação.',
      actor: 'by',
      inputSchema: schema({ id: str('Id do item.'), reason: str('O que não está certo, nas palavras do cliente.'), by: str('Nome do cliente.') }, ['id', 'reason', 'by']),
      handler: ({ id, reason, by }) => {
        guard(by);
        const intent = own(id, by, 'recusa');
        if (intent.status !== 'verifying' || !intent.approved_by) throw new Error(`${intent.id} ainda não foi entregue para aceite (${stateOf(intent)}).`);
        const line = transition(store, { id: intent.id, status: 'ready', by, reason });
        store.append('client_decision', by, { intent: intent.id, result: 'rejected', reason, ...CHANNEL });
        return `${line}\nRecusa registrada. O time corrige os exemplos e o item volta para a fila.`;
      },
    },
    {
      name: 'new_request',
      description: 'Registra um pedido novo ou um problema que o cliente encontrou. Antes de chamar, pergunte quem precisa, por quê, e peça um ou dois exemplos concretos do resultado esperado. O pedido entra em preparação e em "A ordenar"; quem ordena a fila é o Dono da intenção.',
      actor: 'by',
      inputSchema: schema({
        title: str('Título curto.'), problem: str('Quem precisa, por quê, e o que acontece se não for feito. Em um problema: o que aconteceu e o que deveria ter acontecido.'),
        examples: list('Exemplos concretos do resultado esperado, com valores reais, se o cliente souber dar.'),
        kind: str('request para pedido novo; problem para algo que não funciona.', { enum: ['request', 'problem'] }),
        about: str('Id do item entregue a que o problema se refere.'), by: str('Nome do cliente.'),
      }, ['title', 'problem', 'by']),
      handler: ({ title, problem, examples = [], kind = 'request', about, by }) => {
        guard(by);
        const intent = {
          id: store.nextIntentId(), title: kind === 'problem' ? `Problema: ${title}` : title, status: 'draft', requested_by: by, owner: '', approved_by: '',
          risk: 'low', created: store.today(), started: '', accepted: '', reopened: 0,
          sections: { Problema: about ? `${problem}\n\nRefere-se a ${about}.` : problem, 'Exemplos de aceite': numbered(examples), 'Fora do escopo': '- (a definir com o time)', 'Evidência': '' },
        };
        const file = store.saveIntent(intent);
        const q = store.queue();
        store.saveQueue({ ...q, unordered: [...q.unordered, intent.id] });
        store.append('intent_created', by, { intent: intent.id, title: intent.title, kind, ...CHANNEL });
        return `Pedido registrado como ${intent.id} (${file}), em preparação. O time completa os exemplos de aceite, pede a sua confirmação e decide a ordem na fila.`;
      },
    },
    {
      name: 'search_my_history',
      description: 'Procura nos pedidos do cliente e nas conversas dele com o time: pedidos, dúvidas feitas a ele, respostas que deu, confirmações, aceites e recusas. Não alcança o histórico interno do time. Cite o registro de origem; se nada for encontrado, diga que não há registro.',
      actor: 'by',
      inputSchema: schema({ query: str('Palavras a procurar.'), by: str('Nome do cliente.') }, ['query', 'by']),
      handler: ({ query, by }) => {
        guard(by);
        const words = fold(query).split(/\s+/).filter((w) => w.length > 2);
        if (!words.length) throw new Error('Informe ao menos uma palavra com três letras ou mais.');
        const score = (text) => { const t = fold(text); return words.filter((w) => t.includes(w)).length; };
        const visible = store.events().filter((e) => e.channel === 'client' || e.type === 'client_conversation' || (e.type === 'question' && forClient(e)) || (e.type === 'answer' && (isClient(config, e.by) || slug(e.by) === 'cliente')));
        const line = (e) => {
          const d = e.at.slice(0, 10);
          if (e.type === 'question') return `${d} · dúvida do time: ${e.question}`;
          if (e.type === 'answer') return `${d} · resposta de ${e.by}: ${e.answer} (à dúvida: ${e.asked})`;
          if (e.type === 'client_confirmation') return `${d} · ${e.by} ${e.ok ? 'confirmou' : `pediu correção em`} ${e.intent}${e.correction ? `: ${e.correction}` : ''}`;
          if (e.type === 'client_decision') return `${d} · ${e.by} ${e.result === 'accepted' ? 'aceitou' : 'recusou'} ${e.intent}${e.reason ? `: ${e.reason}` : ''}`;
          if (e.type === 'client_conversation') return `${d} · conversa com o time · aceitos: ${(e.accepted ?? []).join(', ') || '-'}; recusados: ${(e.rejected ?? []).join(', ') || '-'}`;
          return `${d} · pedido ${e.intent} registrado: ${e.title}`;
        };
        const hits = [
          ...visible.map((e) => ({ n: score(JSON.stringify(e)), at: e.at, text: line(e), ref: e.id })),
          ...store.intents().filter((i) => mine(i, by)).map((i) => ({ n: score(`${i.title} ${i.sections.Problema} ${i.sections['Exemplos de aceite']}`), at: i.created, text: `pedido ${label(i)} · ${stateOf(i)}`, ref: i.id })),
        ].filter((h) => h.n > 0).sort((a, b) => b.n - a.n || b.at.localeCompare(a.at)).slice(0, 10);
        return hits.length ? hits.map((h) => `- ${h.text} [${h.ref}]`).join('\n') : 'Nada encontrado. Não há registro sobre isso; não suponha uma resposta.';
      },
    },
  ];
}
