// Claude Code installed on the hub's machine, through the Claude Agent SDK, with the login of that
// machine (no API key in the hub). Its built-in tools (files, shell, web) are all switched off:
// it reaches only the Aigile tools, served in-process, so the same approval and audit apply.
//   AIGILE_AGENT_CLAUDE_CODE=1        turn it on (on by default with AIGILE_DEV_LOGIN=1)
//   AIGILE_AGENT_CLAUDE_CODE_MODEL    optional model; default is Claude Code's own
//   AIGILE_AGENT_CLAUDE_CODE_PATH     optional path of the claude executable; default: the claude on
//                                     PATH, else the SDK's own binary (which the built server does
//                                     not carry)
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { createSdkMcpServer, query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { AgentTool, Provider, ProviderSession, TurnContext } from './types.ts';

export function claudeCodeProvider(env = process.env): Provider {
  const on = env.AIGILE_AGENT_CLAUDE_CODE === '1' || (env.AIGILE_DEV_LOGIN === '1' && env.AIGILE_AGENT_CLAUDE_CODE !== '0');
  const model = env.AIGILE_AGENT_CLAUDE_CODE_MODEL ?? '';
  executable = env.AIGILE_AGENT_CLAUDE_CODE_PATH || onPath(env);
  return {
    id: 'claude-code',
    label: 'Claude Code (desta máquina)',
    model: model || 'padrão do Claude Code',
    unavailable: () => (on ? undefined : 'Ative com AIGILE_AGENT_CLAUDE_CODE=1. Usa o login do Claude Code da máquina do hub.'),
    createSession: (state) => new ClaudeCodeSession(model, state),
  };
}

let executable: string | undefined;

/** The claude executable on PATH, if any. */
function onPath(env: NodeJS.ProcessEnv) {
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter)) for (const n of names) if (dir && existsSync(join(dir, n))) return join(dir, n);
  return undefined;
}

/** The Agent SDK takes zod shapes; the hub's tools carry JSON Schema. */
function shapeOf(schema: AgentTool['inputSchema']): Record<string, z.ZodType> {
  try {
    const converted = z.fromJSONSchema(schema as never);
    if (converted instanceof z.ZodObject) return converted.shape as Record<string, z.ZodType>;
  } catch { /* fall through */ }
  // Accept any argument the tool declares; the hub validates them anyway.
  return Object.fromEntries(Object.keys(schema.properties ?? {}).map((k) => [k, z.any().optional()]));
}

class ClaudeCodeSession implements ProviderSession {
  private sessionId: string | undefined;

  private model: string;

  constructor(model: string, state?: unknown) {
    this.model = model;
    // Claude Code keeps the conversation in its own session files; the hub keeps the id to resume it.
    const saved = (state as { sessionId?: unknown } | undefined)?.sessionId;
    if (typeof saved === 'string') this.sessionId = saved;
  }

  state() {
    return { sessionId: this.sessionId ?? null };
  }

  async turn(userText: string, ctx: TurnContext) {
    const server = createSdkMcpServer({
      name: 'aigile',
      version: '1.0.0',
      alwaysLoad: true,
      tools: ctx.tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: shapeOf(t.inputSchema),
        handler: async (args: Record<string, unknown>) => {
          const out = await ctx.runTool(randomUUID(), t.name, args ?? {});
          return { content: [{ type: 'text' as const, text: out.text || '(sem texto)' }], isError: !out.ok };
        },
      })),
    });
    const abortController = new AbortController();
    const onAbort = () => abortController.abort();
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    try {
      const run = query({
        prompt: userText,
        options: {
          systemPrompt: ctx.system,
          tools: [],
          mcpServers: { aigile: server },
          // Allowed here because the hub asks the person itself, inside runTool.
          allowedTools: ctx.tools.map((t) => `mcp__aigile__${t.name}`),
          settingSources: [],
          includePartialMessages: true,
          maxTurns: 30,
          cwd: tmpdir(),
          abortController,
          ...(this.model ? { model: this.model } : {}),
          ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
          ...(this.sessionId ? { resume: this.sessionId } : {}),
        },
      });
      for await (const m of run) {
        if ('session_id' in m && typeof m.session_id === 'string') this.sessionId = m.session_id;
        if (m.type === 'stream_event' && !m.parent_tool_use_id) {
          const e = m.event;
          if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') ctx.emit({ type: 'text', delta: e.delta.text });
        } else if (m.type === 'result' && m.subtype !== 'success') {
          throw new Error(`O Claude Code parou: ${m.subtype}`);
        }
      }
    } finally {
      ctx.signal.removeEventListener('abort', onAbort);
    }
  }
}
