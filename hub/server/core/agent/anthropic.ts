// Claude through the Anthropic API (ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN). The hub runs the
// tool loop itself so each call can wait for the person's approval.
import Anthropic from '@anthropic-ai/sdk';
import type { Provider, ProviderSession, TurnContext } from './types.ts';

const MAX_STEPS = 25;

export function anthropicProvider(env = process.env): Provider {
  const model = env.AIGILE_AGENT_ANTHROPIC_MODEL || 'claude-opus-5-5';
  return {
    id: 'anthropic',
    label: 'Claude (API da Anthropic)',
    model,
    unavailable: () => (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN ? undefined : 'Defina ANTHROPIC_API_KEY no servidor do hub.'),
    createSession: (state) => new AnthropicSession(model, state),
  };
}

/**
 * Claude with the person's own Anthropic key (sealed in the hub, see keys.ts). The key is passed in
 * already opened, for this request only; usage is billed to the person's Anthropic account.
 */
export function personalAnthropicProvider(apiKey: string | undefined, keysEnabled: boolean, env = process.env): Provider {
  const model = env.AIGILE_AGENT_ANTHROPIC_MODEL || 'claude-opus-5-5';
  return {
    id: 'anthropic-own',
    label: 'Claude com a sua chave',
    model,
    unavailable: () => (!keysEnabled ? 'Este hub não guarda chaves pessoais (falta AIGILE_SECRET_KEY no servidor).' : apiKey ? undefined : 'Informe a sua chave da API da Anthropic para usar o assistente aqui.'),
    createSession: (state) => new AnthropicSession(model, state, apiKey),
  };
}

/**
 * Claude with the project's own Anthropic key, set by whoever administers the project (sealed in
 * project_secrets, see integrations.ts). Usage is billed to the project's Anthropic account.
 */
export function projectAnthropicProvider(apiKey: string | undefined, keysEnabled: boolean, env = process.env): Provider {
  const model = env.AIGILE_AGENT_ANTHROPIC_MODEL || 'claude-opus-5-5';
  return {
    id: 'anthropic-project',
    label: 'Claude (chave do projeto)',
    model,
    unavailable: () => (!keysEnabled ? 'Este hub não guarda chaves (falta AIGILE_SECRET_KEY no servidor).' : apiKey ? undefined : 'Quem administra o projeto ainda não informou a chave da Anthropic do projeto.'),
    createSession: (state) => new AnthropicSession(model, state, apiKey),
  };
}

class AnthropicSession implements ProviderSession {
  private client: Anthropic;
  private messages: Anthropic.Beta.BetaMessageParam[] = [];

  private model: string;

  constructor(model: string, state?: unknown, apiKey?: string) {
    this.model = model;
    this.client = apiKey ? new Anthropic({ apiKey, authToken: null }) : new Anthropic();
    const saved = (state as { messages?: unknown } | undefined)?.messages;
    if (Array.isArray(saved)) this.messages = saved as Anthropic.Beta.BetaMessageParam[];
  }

  state() {
    return { messages: this.messages };
  }

  async turn(userText: string, ctx: TurnContext) {
    const start = this.messages.length;
    this.messages.push({ role: 'user', content: userText });
    const tools: Anthropic.Beta.BetaTool[] = ctx.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
      eager_input_streaming: true,
    }));
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const stream = this.client.beta.messages.stream(
          {
            model: this.model,
            max_tokens: 64000,
            system: ctx.system,
            tools,
            messages: this.messages,
            cache_control: { type: 'ephemeral' },
            output_config: { effort: 'medium' },
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
          },
          { signal: ctx.signal },
        );
        stream.on('text', (delta) => ctx.emit({ type: 'text', delta }));
        const message = await stream.finalMessage();

        if (message.stop_reason === 'refusal') {
          // The model declined; drop the turn so the history stays valid.
          this.messages.length = start;
          ctx.emit({ type: 'error', message: 'O modelo recusou este pedido. Tente reformular.' });
          return;
        }
        this.messages.push({ role: 'assistant', content: message.content });
        if (message.stop_reason === 'pause_turn') continue;

        const uses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
        if (!uses.length) return;
        if (message.stop_reason === 'max_tokens') throw new Error('A resposta do modelo foi cortada no meio de uma chamada de ferramenta.');

        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const use of uses) {
          const args = use.input && typeof use.input === 'object' && !Array.isArray(use.input) ? (use.input as Record<string, unknown>) : {};
          const out = await ctx.runTool(use.id, use.name, args);
          results.push({ type: 'tool_result', tool_use_id: use.id, content: out.text || '(sem texto)', is_error: !out.ok });
        }
        this.messages.push({ role: 'user', content: results });
      }
      ctx.emit({ type: 'error', message: `Parei depois de ${MAX_STEPS} passos. Peça para continuar se precisar.` });
    } catch (err) {
      // A turn cut by an error or by Parar leaves the history as it was before it.
      this.messages.length = start;
      throw err;
    }
  }
}

export function describeAnthropicError(err: unknown): string | undefined {
  if (err instanceof Anthropic.AuthenticationError) return 'A chave da Anthropic foi recusada. Confira ANTHROPIC_API_KEY.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'A chave da Anthropic não tem acesso a este modelo.';
  if (err instanceof Anthropic.RateLimitError) return 'Limite de uso da Anthropic atingido. Tente de novo em instantes.';
  if (err instanceof Anthropic.APIError) return `Erro da API da Anthropic (${err.status ?? 'sem status'}): ${err.message}`;
  return undefined;
}
