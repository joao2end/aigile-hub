// Any server that speaks the OpenAI chat completions API with function calling: OpenAI,
// OpenRouter, Ollama, LM Studio, vLLM...
//   AIGILE_AGENT_OPENAI_MODEL     model name (required to turn this provider on)
//   AIGILE_AGENT_OPENAI_BASE_URL  default https://api.openai.com/v1 (Ollama: http://localhost:11434/v1)
//   AIGILE_AGENT_OPENAI_API_KEY   bearer key (falls back to OPENAI_API_KEY; local servers need none)
import type { Provider, ProviderSession, TurnContext } from './types.ts';

const MAX_STEPS = 25;

interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export function openaiProvider(env = process.env): Provider {
  const model = env.AIGILE_AGENT_OPENAI_MODEL ?? '';
  const baseUrl = (env.AIGILE_AGENT_OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const apiKey = env.AIGILE_AGENT_OPENAI_API_KEY || env.OPENAI_API_KEY || '';
  let host = baseUrl;
  try { host = new URL(baseUrl).host; } catch { /* keep as is */ }
  return {
    id: 'openai',
    label: `Compatível com OpenAI (${host})`,
    model: model || '—',
    unavailable: () => (model ? undefined : 'Defina AIGILE_AGENT_OPENAI_MODEL (e a URL base, se não for a OpenAI).'),
    createSession: (state) => new OpenAISession(baseUrl, apiKey, model, state),
  };
}

class OpenAISession implements ProviderSession {
  private history: ChatMessage[] = [];

  private baseUrl: string;
  private apiKey: string;
  private model: string;

  constructor(baseUrl: string, apiKey: string, model: string, state?: unknown) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.model = model;
    const saved = (state as { history?: unknown } | undefined)?.history;
    if (Array.isArray(saved)) this.history = saved as ChatMessage[];
  }

  state() {
    return { history: this.history };
  }

  async turn(userText: string, ctx: TurnContext) {
    const start = this.history.length;
    this.history.push({ role: 'user', content: userText });
    const tools = ctx.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const { text, calls, finish } = await this.complete([{ role: 'system', content: ctx.system }, ...this.history], tools, ctx);
        this.history.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
        if (!calls.length) {
          if (finish === 'length') ctx.emit({ type: 'error', message: 'A resposta do modelo foi cortada (limite de tamanho).' });
          return;
        }
        for (const call of calls) {
          let args: Record<string, unknown> = {};
          let bad = false;
          try {
            const parsed = JSON.parse(call.function.arguments || '{}');
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed;
            else bad = true;
          } catch { bad = true; }
          const out = bad
            ? { ok: false, text: 'Os argumentos não eram um objeto JSON válido. Corrija e chame de novo.' }
            : await ctx.runTool(call.id, call.function.name, args);
          this.history.push({ role: 'tool', tool_call_id: call.id, content: out.ok ? out.text : `Erro: ${out.text}` });
        }
      }
      ctx.emit({ type: 'error', message: `Parei depois de ${MAX_STEPS} passos. Peça para continuar se precisar.` });
    } catch (err) {
      this.history.length = start;
      throw err;
    }
  }

  /** One streamed completion: text goes to the chat as it arrives, tool calls are collected. */
  private async complete(messages: ChatMessage[], tools: unknown[], ctx: TurnContext) {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
      body: JSON.stringify({ model: this.model, messages, tools, stream: true }),
      signal: ctx.signal,
    });
    if (!res.ok || !res.body) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`O provedor respondeu ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    let text = '';
    let finish: string | null = null;
    const calls: ToolCall[] = [];
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        let json: any;
        try { json = JSON.parse(data); } catch { continue; }
        if (json.error) throw new Error(`O provedor devolveu erro: ${json.error.message ?? JSON.stringify(json.error)}`);
        const choice = json.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finish = choice.finish_reason;
        const delta = choice.delta ?? {};
        if (typeof delta.content === 'string' && delta.content) {
          text += delta.content;
          ctx.emit({ type: 'text', delta: delta.content });
        }
        for (const tc of delta.tool_calls ?? []) {
          const i = typeof tc.index === 'number' ? tc.index : calls.length;
          calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function?.name) calls[i].function.name += tc.function.name;
          if (tc.function?.arguments) calls[i].function.arguments += tc.function.arguments;
        }
      }
    }
    const done = calls.filter(Boolean).map((c, n) => ({ ...c, id: c.id || `call_${Date.now()}_${n}` }));
    return { text, calls: done, finish };
  }
}
