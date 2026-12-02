// The chat with the hub's agent: sends a message, reads the server-sent events of the turn and
// keeps the transcript the page renders. State is per tab; the server keeps the model's memory.

export interface AgentProvider { id: string; label: string; model: string; unavailable: string | null }

export type ToolState = 'running' | 'waiting' | 'ok' | 'error' | 'denied';
export interface ToolPart { kind: 'tool'; id: string; name: string; args: Record<string, unknown>; needsApproval: boolean; state: ToolState; result?: string }
export interface TextPart { kind: 'text'; text: string }
export type Part = TextPart | ToolPart;
export interface ChatEntry { id: string; role: 'user' | 'assistant'; parts: Part[]; error?: string | null; stopped?: boolean }
export interface ConversationSummary { id: string; title: string; provider: string; model: string; createdAt: string; updatedAt: string; busy: boolean }
interface ConversationDetail extends ConversationSummary { messages: { seq: number; role: 'user' | 'assistant'; parts: Part[]; error: string | null; stopped: boolean; at: string }[] }

/**
 * What is typed in the chat and not sent yet. Shared state, so it survives leaving the page, and
 * another page can leave a request there (the meetings page, to extract a meeting's outputs): the
 * person reads it and sends.
 */
export const useAgentDraft = () => useState<string>('agent-draft', () => '');

let seq = 0;
const nextId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

export function useAgentChat() {
  const project = useProjectSlug();
  const entries = useState<ChatEntry[]>('agent-entries', () => []);
  const conversationId = useState<string | null>('agent-conversation', () => null);
  const conversationProvider = useState<string | null>('agent-conversation-provider', () => null);
  const busy = ref(false);
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

  function reset() {
    entries.value = [];
    conversationId.value = null;
    conversationProvider.value = null;
  }

  /** Opens a saved conversation; returns it, or null when it cannot be read. */
  async function load(id: string) {
    const detail = await $fetch<ConversationDetail>(`/api/agent/conversations/${encodeURIComponent(id)}`).catch(() => null);
    if (!detail) return null;
    entries.value = detail.messages.map((m) => ({ id: `s${m.seq}`, role: m.role, parts: m.parts, error: m.error, stopped: m.stopped }));
    conversationId.value = detail.id;
    conversationProvider.value = detail.provider;
    return detail;
  }

  function current(): ChatEntry {
    const last = entries.value.at(-1);
    if (last?.role === 'assistant') return last;
    const entry: ChatEntry = { id: nextId(), role: 'assistant', parts: [] };
    entries.value.push(entry);
    return entries.value.at(-1)!;
  }

  function findTool(id: string) {
    for (const e of entries.value) for (const p of e.parts) if (p.kind === 'tool' && p.id === id) return p;
    return undefined;
  }

  function apply(ev: any) {
    const entry = current();
    switch (ev.type) {
      case 'conversation':
        conversationId.value = ev.id;
        conversationProvider.value = ev.provider;
        break;
      case 'text': {
        const last = entry.parts.at(-1);
        if (last?.kind === 'text') last.text += ev.delta;
        else entry.parts.push({ kind: 'text', text: ev.delta });
        break;
      }
      case 'tool_call':
        entry.parts.push({ kind: 'tool', id: ev.id, name: ev.name, args: ev.args ?? {}, needsApproval: ev.needsApproval, state: ev.needsApproval ? 'waiting' : 'running' });
        break;
      case 'tool_result': {
        const tool = findTool(ev.id);
        if (tool) {
          tool.state = ev.denied ? 'denied' : ev.ok ? 'ok' : 'error';
          tool.result = ev.text;
        }
        break;
      }
      case 'stopped':
        entry.stopped = true;
        break;
      case 'error':
        entry.error = ev.message;
        break;
    }
  }

  async function send(message: string, provider: string) {
    const text = message.trim();
    if (!text || busy.value) return;
    busy.value = true;
    entries.value.push({ id: nextId(), role: 'user', parts: [{ kind: 'text', text }] });
    entries.value.push({ id: nextId(), role: 'assistant', parts: [] });
    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-aigile-project': project.value ?? '' },
        body: JSON.stringify({ conversationId: conversationId.value, provider, message: text }),
      });
      if (!res.ok || !res.body) {
        const detail = await res.json().catch(() => null);
        if (res.status === 410) conversationId.value = null;
        throw new Error(detail?.statusMessage ?? detail?.message ?? `O hub respondeu ${res.status}.`);
      }
      reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let cut: number;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const chunk = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          for (const line of chunk.split('\n')) {
            if (!line.startsWith('data:')) continue;
            try { apply(JSON.parse(line.slice(5).trim())); } catch { /* ignore a broken event */ }
          }
        }
      }
    } catch (err) {
      current().error = err instanceof Error ? err.message : String(err);
    } finally {
      reader = null;
      busy.value = false;
      // A tool still waiting when the stream ended can no longer be answered.
      for (const e of entries.value) for (const p of e.parts) if (p.kind === 'tool' && (p.state === 'waiting' || p.state === 'running')) p.state = 'denied';
    }
  }

  async function decide(tool: ToolPart, allow: boolean) {
    if (!conversationId.value) return;
    tool.state = allow ? 'running' : 'denied';
    try {
      await $fetch('/api/agent/decide', { method: 'POST', body: { conversationId: conversationId.value, callId: tool.id, allow } });
    } catch (err: any) {
      tool.state = 'error';
      tool.result = err?.data?.statusMessage ?? 'Não foi possível enviar a decisão.';
    }
  }

  async function stop() {
    if (!conversationId.value) return reader?.cancel();
    await $fetch('/api/agent/stop', { method: 'POST', body: { conversationId: conversationId.value } }).catch(() => reader?.cancel());
  }

  return { entries, conversationId, conversationProvider, busy, send, decide, stop, reset, load };
}
