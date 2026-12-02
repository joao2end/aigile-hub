// Conversations with the hub's chat agent. Every conversation is saved: the person's message as it
// arrives, the answer (text and tool calls) when the turn ends, and the model's memory, so a
// conversation can be reopened and continued after the page closes or the hub restarts.
// Closing the page does not stop a turn: it runs to the end and is saved; a write that would need
// the person's permission is refused, since nobody is there to give it.
import { randomUUID } from 'node:crypto';
import type { Db } from '../db.ts';
import type { Caller, Hub } from '../hub.ts';
import { anthropicProvider, describeAnthropicError, personalAnthropicProvider, projectAnthropicProvider } from './anthropic.ts';
import { personalKeysEnabled } from './keys.ts';
import { claudeCodeProvider } from './claude-code.ts';
import { openaiProvider } from './openai.ts';
import { appendMessage, createConversation, findConversation, saveProviderState } from './store.ts';
import { READ_ONLY_TOOLS, type AgentEvent, type ChatPart, type Provider, type ProviderSession, type ToolOutcome } from './types.ts';

const IDLE_MS = 60 * 60 * 1000;

export interface Conversation {
  id: string;
  projectId: number;
  caller: Caller;
  provider: Provider;
  session: ProviderSession;
  saved: boolean;
  busy: boolean;
  detached: boolean;
  abort?: AbortController;
  pending: Map<string, (allow: boolean) => void>;
  touched: number;
}

/** Conversations in use; the database has all of them. */
const live = new Map<string, Conversation>();

/** The keys a conversation may use, already opened: the project's (set by its administrators) and the person's own. */
export interface PersonalKeys { anthropic?: string; project?: string }

/** Providers that only the server's environment turns on; the list hides them while they are off. */
const SERVER_ONLY = new Set(['anthropic', 'claude-code', 'openai']);

/** Read from the environment on each call, so a changed setting needs no restart of this module. */
export function providers(keys: PersonalKeys = {}): Provider[] {
  const sealing = personalKeysEnabled();
  return [projectAnthropicProvider(keys.project, sealing), personalAnthropicProvider(keys.anthropic, sealing), anthropicProvider(), claudeCodeProvider(), openaiProvider()];
}

export function listProviders(keys: PersonalKeys = {}) {
  return providers(keys)
    .map((p) => ({ id: p.id, label: p.label, model: p.model, unavailable: p.unavailable() ?? null }))
    .filter((p) => !(SERVER_ONLY.has(p.id) && p.unavailable));
}

function sweep() {
  const now = Date.now();
  for (const [id, c] of live) if (!c.busy && now - c.touched > IDLE_MS) live.delete(id);
}

export class AgentError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * The caller's conversation in one project (from memory or from the database), or a new one on the
 * chosen provider. A conversation never leaves the project it started in.
 */
export async function openConversation(db: Db, projectId: number, caller: Caller, id: string | undefined, providerId: string | undefined, personal: PersonalKeys = {}): Promise<Conversation> {
  sweep();
  if (id) {
    const found = live.get(id);
    if (found) {
      if (found.projectId !== projectId) throw new AgentError(404, 'Conversa não encontrada.');
      if (found.caller.name !== caller.name) throw new AgentError(403, 'Esta conversa é de outra pessoa.');
      // The role may have changed since the conversation was opened.
      found.caller = caller;
      return found;
    }
    const saved = await findConversation(db, id);
    if (!saved || saved.projectId !== projectId) throw new AgentError(404, 'Conversa não encontrada.');
    if (saved.person !== caller.name) throw new AgentError(403, 'Esta conversa é de outra pessoa.');
    const provider = providers(personal).find((p) => p.id === saved.provider);
    if (!provider) throw new AgentError(400, `O provedor ${saved.provider} desta conversa não existe mais no hub.`);
    const reason = provider.unavailable();
    if (reason) throw new AgentError(400, `Esta conversa usa ${provider.label}, que não está disponível agora. ${reason}`);
    const conv = make(saved.id, projectId, caller, provider, provider.createSession(saved.providerState), true);
    live.set(conv.id, conv);
    return conv;
  }
  const all = providers(personal);
  const provider = all.find((p) => p.id === providerId) ?? all.find((p) => !p.unavailable());
  if (!provider) throw new AgentError(400, 'Nenhum provedor de IA está configurado no hub.');
  const reason = provider.unavailable();
  if (reason) throw new AgentError(400, reason);
  const conv = make(randomUUID(), projectId, caller, provider, provider.createSession(), false);
  live.set(conv.id, conv);
  return conv;
}

function make(id: string, projectId: number, caller: Caller, provider: Provider, session: ProviderSession, saved: boolean): Conversation {
  return { id, projectId, caller, provider, session, saved, busy: false, detached: false, pending: new Map(), touched: Date.now() };
}

/** Forgets a conversation kept in memory, as a restart of the hub does (tests). */
export function forgetLive(id: string) {
  live.delete(id);
}

/** Whether a turn of this conversation is running right now (in this hub process). */
export function isBusy(id: string) {
  return live.get(id)?.busy ?? false;
}

function find(caller: Caller, id: string) {
  const conv = live.get(id);
  if (!conv || conv.caller.name !== caller.name) throw new AgentError(404, 'Conversa não encontrada.');
  return conv;
}

export function decide(caller: Caller, id: string, callId: string, allow: boolean) {
  const resolve = find(caller, id).pending.get(callId);
  if (!resolve) throw new AgentError(409, 'Essa ação não está mais esperando resposta.');
  resolve(allow);
}

export function stop(caller: Caller, id: string) {
  find(caller, id).abort?.abort();
}

/** The page closed: the turn goes on, but nobody can answer a permission request any more. */
export function detach(conv: Conversation) {
  conv.detached = true;
  for (const resolve of conv.pending.values()) resolve(false);
}

function systemPrompt(caller: Caller, project: string, instructions: string) {
  return [
    `Você é o assistente do hub Aigile, num chat dentro do próprio hub, no projeto ${project}. Você fala com ${caller.name} (${caller.role === 'client' ? 'cliente do projeto' : 'pessoa do time'}).`,
    'Responda em português do Brasil, direto e curto. Consulte o hub com as ferramentas antes de afirmar algo sobre o trabalho, e cite o id da intenção ou do registro de onde veio a informação.',
    'Ferramentas que só leem rodam na hora. Ferramentas que gravam mostram um pedido de confirmação para a pessoa: chame a ferramenta com os argumentos completos e espere. Se a pessoa recusar, não tente de novo; pergunte o que ela quer mudar.',
    'Você age em nome da pessoa, e o hub registra cada ação com o nome dela. Nunca registre decisão, aprovação ou aceite que ela não pediu de forma explícita.',
    instructions,
  ].join('\n\n');
}

function describeError(err: unknown) {
  return describeAnthropicError(err) ?? (err instanceof Error ? err.message : String(err));
}

/** Collects the assistant's side of a turn in the shape the page shows and the database keeps. */
function recorder() {
  const parts: ChatPart[] = [];
  let error: string | null = null;
  let stopped = false;
  const apply = (e: AgentEvent) => {
    if (e.type === 'text') {
      const last = parts.at(-1);
      if (last?.kind === 'text') last.text += e.delta;
      else parts.push({ kind: 'text', text: e.delta });
    } else if (e.type === 'tool_call') {
      parts.push({ kind: 'tool', id: e.id, name: e.name, args: e.args, needsApproval: e.needsApproval, state: e.needsApproval ? 'waiting' : 'running' });
    } else if (e.type === 'tool_result') {
      const tool = parts.find((p) => p.kind === 'tool' && p.id === e.id);
      if (tool?.kind === 'tool') {
        tool.state = e.denied ? 'denied' : e.ok ? 'ok' : 'error';
        tool.result = e.text;
      }
    } else if (e.type === 'error') error = e.message;
    else if (e.type === 'stopped') stopped = true;
  };
  const result = () => {
    for (const p of parts) if (p.kind === 'tool' && (p.state === 'waiting' || p.state === 'running')) p.state = 'denied';
    return { parts, error, stopped };
  };
  return { apply, result };
}

/** Runs one turn, sending events as they happen and saving it. Never throws. */
export async function runTurn(conv: Conversation, hub: Hub, db: Db, text: string, send: (e: AgentEvent) => void) {
  if (conv.busy) {
    send({ type: 'error', message: 'O assistente ainda está respondendo a mensagem anterior.' });
    send({ type: 'done' });
    return;
  }
  conv.busy = true;
  conv.detached = false;
  conv.touched = Date.now();
  const abort = new AbortController();
  conv.abort = abort;
  const rec = recorder();
  const emit = (e: AgentEvent) => {
    rec.apply(e);
    send(e);
  };

  try {
    // The person's message is saved before the model sees it.
    if (!conv.saved) {
      await createConversation(db, { id: conv.id, projectId: conv.projectId, person: conv.caller.name, provider: conv.provider.id, model: conv.provider.model, firstMessage: text });
      conv.saved = true;
    }
    await appendMessage(db, conv.id, { role: 'user', parts: [{ kind: 'text', text }] });
  } catch (err) {
    console.error('[agent] could not save the message', err);
    send({ type: 'error', message: 'Não foi possível salvar a mensagem no banco do hub. Nada foi enviado ao modelo.' });
    conv.busy = false;
    conv.abort = undefined;
    send({ type: 'done' });
    return;
  }
  send({ type: 'conversation', id: conv.id, provider: conv.provider.id, model: conv.provider.model });

  const runTool = async (id: string, name: string, args: Record<string, unknown>): Promise<ToolOutcome> => {
    const needsApproval = !READ_ONLY_TOOLS.has(name);
    emit({ type: 'tool_call', id, name, args, needsApproval });
    if (needsApproval) {
      const allow = conv.detached ? false : await new Promise<boolean>((resolve) => {
        if (abort.signal.aborted) return resolve(false);
        conv.pending.set(id, resolve);
        abort.signal.addEventListener('abort', () => resolve(false), { once: true });
      });
      conv.pending.delete(id);
      if (!allow) {
        const text = conv.detached
          ? `${conv.caller.name} fechou a página antes de autorizar esta ação. Nada foi gravado.`
          : `${conv.caller.name} não autorizou esta ação. Nada foi gravado.`;
        emit({ type: 'tool_result', id, ok: false, text, denied: true });
        return { ok: false, text };
      }
    }
    if (abort.signal.aborted) return { ok: false, text: 'Interrompido pela pessoa.' };
    const out = await hub.call(conv.caller, 'agent', name, args);
    emit({ type: 'tool_result', id, ok: out.ok, text: out.text });
    return out;
  };

  try {
    const profile = await hub.agentProfile(conv.caller);
    await conv.session.turn(text, { system: systemPrompt(conv.caller, hub.project.name, profile.instructions), tools: profile.tools, signal: abort.signal, emit, runTool });
  } catch (err) {
    if (abort.signal.aborted) emit({ type: 'stopped' });
    else {
      console.error('[agent]', err);
      emit({ type: 'error', message: describeError(err) });
    }
  } finally {
    for (const resolve of conv.pending.values()) resolve(false);
    conv.pending.clear();
    try {
      await appendMessage(db, conv.id, { role: 'assistant', ...rec.result() });
      await saveProviderState(db, conv.id, conv.caller.name, conv.session.state());
    } catch (err) {
      console.error('[agent] could not save the answer', err);
      send({ type: 'error', message: 'A resposta não pôde ser salva no banco do hub.' });
    }
    conv.busy = false;
    conv.abort = undefined;
    conv.touched = Date.now();
    send({ type: 'done' });
  }
}
