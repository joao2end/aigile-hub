// The hub's chat agent: the hub sits between a model and the Aigile tools. The model only sees the
// tools the caller's role reaches; every call goes through Hub.call (rules, refusals, audit), and a
// tool that writes waits for the person to allow it in the chat.

/** What the browser receives, one JSON object per server-sent event. */
export type AgentEvent =
  | { type: 'conversation'; id: string; provider: string; model: string }
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown>; needsApproval: boolean }
  | { type: 'tool_result'; id: string; ok: boolean; text: string; denied?: boolean }
  | { type: 'stopped' }
  | { type: 'error'; message: string }
  | { type: 'done' };

export interface AgentTool {
  name: string;
  description: string;
  inputSchema: { type: string; properties?: Record<string, unknown>; required?: string[] };
}

export interface ToolOutcome { ok: boolean; text: string }

/** What a provider gets for one turn of the conversation. */
export interface TurnContext {
  system: string;
  tools: AgentTool[];
  signal: AbortSignal;
  emit(event: AgentEvent): void;
  /** Shows the call, asks the person when the tool writes, runs it through the hub. */
  runTool(id: string, name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
}

/** One conversation's memory on one provider (each keeps history in its own format). */
export interface ProviderSession {
  turn(userText: string, ctx: TurnContext): Promise<void>;
  /** The memory to save after each turn; createSession(state) brings it back after a restart. */
  state(): unknown;
}

export interface Provider {
  id: string;
  label: string;
  model: string;
  /** Why it cannot be used here, or undefined when it can. */
  unavailable(): string | undefined;
  createSession(state?: unknown): ProviderSession;
}

/** Tools that only read. Everything else changes the hub and asks the person first. */
export const READ_ONLY_TOOLS = new Set([
  'status', 'list_intents', 'get_intent', 'get_harness', 'harness_review_data', 'intent_code',
  'my_panel', 'read_file', 'repo_activity', 'repositories', 'search', 'search_code',
  'search_my_history', 'team_digest', 'timeline', 'client_brief', 'playbook', 'list_designs',
  'list_meetings', 'get_meeting',
]);

/** The chat as the page shows it, saved per message. */
export type ToolState = 'running' | 'waiting' | 'ok' | 'error' | 'denied';
export type ChatPart =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; id: string; name: string; args: Record<string, unknown>; needsApproval: boolean; state: ToolState; result?: string };
