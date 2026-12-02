// The hub service: who may call which tool, and how a call reaches the database. Every tool call,
// from an AI assistant (MCP), from the web interface or from a test, goes through call() here:
//   1. one transaction, with an advisory lock, so calls never interleave their writes;
//   2. the whole state is loaded into a MemoryStore and the kit's tool handler runs unchanged;
//   3. on success, what changed is written back (intents with a new version each, the queue, the
//      harness, new events); on a refusal, nothing is written;
//   4. every call is recorded in the audit, refused or not.
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { createHandler } from 'aigile-kit/hub/lib/rpc.mjs';
import { playbooksFor, playbookTool, asPrompts } from 'aigile-kit/hub/lib/playbooks.mjs';
import { clientTools } from 'aigile-kit/hub/lib/tools-client.mjs';
import { memoryTools } from 'aigile-kit/hub/lib/tools-memory.mjs';
import { repoTools } from 'aigile-kit/hub/lib/tools-repo.mjs';
import { ritualTools } from 'aigile-kit/hub/lib/tools-rituals.mjs';
import { workTools } from 'aigile-kit/hub/lib/tools-work.mjs';
import { publish } from './bus.ts';
import type { Database, Db } from './db.ts';
import { emptyState, MemoryStore, type HubEvent, type HubState, type Intent } from './memory-store.ts';
import * as t from './schema.ts';

export const VERSION = '1.0.0';
export type Role = 'team' | 'client';
export type Via = 'mcp' | 'ui' | 'agent' | 'webhook' | 'system' | 'test';
export interface Caller { name: string; role: Role }

/** Servers each role reaches (same as kit/hub/lib/config.mjs). */
export const ACCESS: Record<Role, string[]> = { team: ['work', 'memory', 'rituals', 'repo'], client: ['client'] };

const RULES = 'Regras do Aigile: a IA prepara, registra e consulta; quem decide, aprova e aceita são pessoas. Nunca registre um agente como responsável, aprovador ou autor de decisão. Ao responder com dados do hub, cite o registro de origem. Se não há registro, diga que não há.';
const SERVERS: Record<string, { tools: (store: MemoryStore, ctx: ToolContext) => Tool[]; instructions: string }> = {
  work: { tools: workTools as never, instructions: `Fila de intenções e laço do Aigile. Use status no lugar de um quadro. ${RULES}` },
  memory: { tools: memoryTools as never, instructions: `Memória do time no Aigile: decisões, dúvidas, histórico e as reuniões fora dos ritos, com o que saiu delas (decisões, dúvidas, pendências e intenções). Registre toda decisão tomada em conversa. ${RULES}` },
  rituals: { tools: ritualTools as never, instructions: `Check-in diário, Conversa com o cliente e Revisão do harness do Aigile. ${RULES}` },
  repo: { tools: repoTools as never, instructions: `O código como contexto no Aigile: os repositórios ficam no GitHub e o hub só lê. Uma intenção se liga ao código pelo id dela no nome do ramo, no título do pull request ou na mensagem do commit. ${RULES}` },
  client: { tools: clientTools as never, instructions: `Canal do cliente no Aigile. Você atende o cliente do projeto, em linguagem de negócio. Comece por my_panel. Registre só o que o cliente disse; aceite, recusa e confirmação exigem que ele diga isso de forma explícita. Não prometa prazo: informe o estado do item e o ritmo observado. O cliente não vê o histórico interno do time e não muda a ordem da fila. ${RULES}` },
};
const TEAM = `Hub do Aigile: a fila e o laço de intenção (use status no lugar de um quadro), a memória do time (registre toda decisão tomada em conversa), os encontros e o código, lido do GitHub. Os procedimentos do framework ficam no hub: antes de conduzir check-in, intenção, construção, verificação, Conversa com o cliente, Revisão do harness ou o registro de uma reunião fora dos ritos (roteiro meeting, que recebe a transcrição, o relato ou o id da reunião), chame playbook com o nome do roteiro e siga o texto. ${RULES}`;

export interface Tool {
  name: string;
  description: string;
  inputSchema: { type: string; properties: Record<string, unknown>; required?: string[] };
  actor?: string;
  handler: (args: Record<string, unknown>) => unknown;
}

export interface Playbook { name: string; description: string; argument?: string; roles: string[]; body: string }

/** The project a Hub instance works on: every read and write below is limited to it. */
export interface HubProject {
  id: number;
  name: string;
  repositories: { id: string; github: string; branch?: string }[];
}

export interface ToolContext {
  config: { name: string; repositories: HubProject['repositories']; people: { name: string; role: Role }[] };
  github?: unknown;
}

export interface HubOptions {
  database: Database;
  project: HubProject;
  playbooks: Playbook[];
  github?: unknown;
  now?: () => Date;
}

type JsonRpc = { jsonrpc: '2.0'; id?: string | number | null; method?: string; params?: Record<string, any> };

const LOCK = 7_310_824; // with the project id: one advisory lock per project

/** The hub of one project. It is cheap to create: one per request, over the shared database. */
export class Hub {
  readonly db: Db;
  readonly now: () => Date;
  readonly opts: HubOptions;
  readonly project: HubProject;
  constructor(opts: HubOptions) {
    this.opts = opts;
    this.db = opts.database.db;
    this.project = opts.project;
    this.now = opts.now ?? (() => new Date());
  }

  // ---------- state ----------

  /** The people of this project, with the role each one has in it. */
  async people() {
    const rows = await this.db.select({ p: t.people, m: t.memberships }).from(t.memberships)
      .innerJoin(t.people, eq(t.people.id, t.memberships.personId))
      .where(eq(t.memberships.projectId, this.project.id)).orderBy(asc(t.people.name));
    return rows.map(({ p, m }) => ({ id: p.id, name: p.name, role: m.role, function: m.function, githubLogin: p.githubLogin, manager: m.manager, active: m.active && p.active }));
  }

  async context(): Promise<ToolContext> {
    const people = (await this.people()).filter((p) => p.active).map((p) => ({ name: p.name, role: p.role }));
    return { config: { name: this.project.name, repositories: this.project.repositories, people }, github: this.opts.github };
  }

  async loadState(db: Db = this.db): Promise<HubState> {
    const id = this.project.id;
    const state = emptyState();
    for (const row of await db.select().from(t.intents).where(eq(t.intents.projectId, id))) state.intents.set(row.id, row.data as Intent);
    const [q] = await db.select().from(t.queue).where(eq(t.queue.projectId, id));
    if (q) state.queue = { ordered: q.ordered as string[], unordered: q.unordered as string[] };
    const [h] = await db.select().from(t.harnessVersions).where(eq(t.harnessVersions.projectId, id)).orderBy(desc(t.harnessVersions.version)).limit(1);
    if (h) state.harness = h.text;
    state.events = (await db.select().from(t.events).where(eq(t.events.projectId, id)).orderBy(asc(t.events.seq))).map((e) => e.data as HubEvent);
    return state;
  }

  /** A read-only store over the current state (for the interface). */
  async snapshot() {
    return new MemoryStore(await this.loadState(), this.now);
  }

  /** Writes what a MemoryStore changed. Runs inside the caller's transaction. */
  async persist(db: Db, store: MemoryStore, by: string | undefined, via: Via) {
    const at = this.now().toISOString();
    const projectId = this.project.id;
    const { changes, state } = store.s;
    for (const id of changes.intents) {
      const data = state.intents.get(id)!;
      const mine = and(eq(t.intents.projectId, projectId), eq(t.intents.id, id));
      const [row] = await db.select({ version: t.intents.version }).from(t.intents).where(mine);
      const version = (row?.version ?? 0) + 1;
      if (row) await db.update(t.intents).set({ data, version, updatedAt: at }).where(mine);
      else await db.insert(t.intents).values({ projectId, id, data, version, updatedAt: at });
      await db.insert(t.intentVersions).values({ projectId, intentId: id, version, data, savedBy: by ?? null, via, at });
    }
    if (changes.queue) {
      await db.insert(t.queue).values({ projectId, ...state.queue, updatedAt: at })
        .onConflictDoUpdate({ target: t.queue.projectId, set: { ordered: state.queue.ordered, unordered: state.queue.unordered, updatedAt: at } });
    }
    if (changes.harness) await db.insert(t.harnessVersions).values({ projectId, text: state.harness, savedBy: by ?? null, via, at });
    for (const e of changes.events) {
      const { ref: _ref, ...data } = e;
      await db.insert(t.events).values({ projectId, id: e.id, at: e.at, type: e.type, by: e.by, data });
    }
  }

  // ---------- servers ----------

  /** What one caller is offered: the tools of the servers the role reaches, and the playbooks. */
  server(store: MemoryStore, ctx: ToolContext, caller: Caller | undefined, kind = 'all') {
    if (kind !== 'all' && !SERVERS[kind]) return undefined;
    const role = caller?.role ?? 'team';
    if (kind !== 'all' && !ACCESS[role].includes(kind)) return undefined;
    const scoped = caller ? store.as(caller.name) : store;
    const kinds = kind === 'all' ? ACCESS[role] : [kind];
    const playbooks = kind === 'all' || kind === 'work' ? playbooksFor(this.opts.playbooks, role) : [];
    const tools: Tool[] = kinds.flatMap((k) => SERVERS[k]!.tools(scoped, ctx));
    if (playbooks.length) tools.push(playbookTool(playbooks) as unknown as Tool);
    const base = kind !== 'all' ? SERVERS[kind]!.instructions : role === 'client' ? SERVERS.client!.instructions : TEAM;
    // Who speaks and when: the assistant must not guess the person (records are in their name) nor
    // take the date from its own machine (the hub's clock dates the records).
    const who = caller ? ` Quem fala por este acesso: ${caller.name} (${caller.role === 'client' ? 'cliente' : 'time'}); registre em nome dessa pessoa, sem perguntar quem é.` : '';
    const instructions = `Projeto deste acesso: ${this.project.name}.${who} Data de hoje no hub: ${this.now().toISOString().slice(0, 10)}. ${base}`;
    return { name: kind === 'all' ? 'aigile' : `aigile-${kind}`, version: VERSION, instructions, tools, prompts: asPrompts(playbooks), person: caller?.name };
  }

  /** The tools a caller may use, without their handlers (for the interface's forms). */
  async toolsFor(caller: Caller) {
    const server = this.server(new MemoryStore(emptyState(), this.now), await this.context(), caller)!;
    return server.tools.map(({ name, description, inputSchema, actor }) => ({ name, description, inputSchema, actor }));
  }

  /**
   * What the hub's own chat agent is given for one caller: the servers' instructions and the
   * tools, with the actor argument left out (the hub fills it with the caller's name anyway).
   */
  async agentProfile(caller: Caller) {
    const server = this.server(new MemoryStore(emptyState(), this.now), await this.context(), caller)!;
    const tools = server.tools.map(({ name, description, inputSchema, actor }) => {
      const schema = structuredClone(inputSchema ?? { type: 'object', properties: {} }) as { type: string; properties?: Record<string, unknown>; required?: string[] };
      if (actor) {
        delete schema.properties?.[actor];
        if (schema.required) schema.required = schema.required.filter((r) => r !== actor);
      }
      return { name, description, inputSchema: schema };
    });
    return { instructions: String(server.instructions ?? ''), tools };
  }

  /**
   * Answers one JSON-RPC message for a caller. Only tools/call touches the data, and it does so
   * through one locked transaction; a refused call leaves the database as it was.
   */
  async rpc(msg: JsonRpc, caller: Caller, via: Via, kind = 'all') {
    const ctx = await this.context();
    if (msg.method !== 'tools/call') {
      const server = this.server(new MemoryStore(emptyState(), this.now), ctx, caller, kind);
      if (!server) return { jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32601, message: `Servidor indisponível: ${kind}` } };
      return createHandler(server)(msg);
    }
    const started = Date.now();
    const tool = String(msg.params?.name ?? '');
    let reply: any;
    const ROLLBACK = Symbol('refused');
    let changed: string[] | undefined;
    try {
      await this.db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(${LOCK}::int, ${this.project.id}::int)`);
        const store = new MemoryStore(await this.loadState(tx as unknown as Db), this.now);
        const server = this.server(store, ctx, caller, kind);
        if (!server) {
          reply = { jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32601, message: `Servidor indisponível: ${kind}` } };
          throw ROLLBACK;
        }
        reply = await createHandler(server)(msg);
        if (reply?.error || reply?.result?.isError) throw ROLLBACK;
        await this.persist(tx as unknown as Db, store, caller.name, via);
        const c = store.changes;
        if (c.intents.size || c.events.length || c.queue || c.harness) changed = [...c.intents];
      });
    } catch (err) {
      if (err !== ROLLBACK) {
        reply = { jsonrpc: '2.0', id: msg.id ?? null, result: { content: [{ type: 'text', text: `Erro: o hub não conseguiu gravar (${(err as Error).message}). Nada foi alterado.` }], isError: true } };
      }
    }
    const text = reply?.result?.content?.[0]?.text ?? reply?.error?.message ?? '';
    // Committed: whoever has this project open sees it now (bus.ts, GET /api/stream).
    if (changed) publish({ type: 'changed', project: this.project.id, at: this.now().toISOString(), by: caller.name, via, action: tool, summary: String(text).split('\n')[0]!.slice(0, 200), intents: changed });
    await this.audit({ caller, via, action: `tool:${tool}`, args: msg.params?.arguments ?? {}, ok: !reply?.error && !reply?.result?.isError, result: text, durationMs: Date.now() - started });
    return reply;
  }

  /** Calls one tool and returns its text (the interface and tests use this). */
  async call(caller: Caller, via: Via, name: string, args: Record<string, unknown> = {}) {
    const reply = await this.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, caller, via);
    const text = String(reply?.result?.content?.[0]?.text ?? reply?.error?.message ?? '');
    return { ok: !reply?.error && !reply?.result?.isError, text };
  }

  /**
   * A write that is not one of the kit's tools (attaching an uploaded file), with the same
   * guarantees as a tool call: one locked transaction, nothing written when `fn` throws, the change
   * published to whoever has the project open, and a line in the audit either way.
   */
  async record(caller: Caller, via: Via, action: string, args: Record<string, unknown>, fn: (store: MemoryStore) => string) {
    const started = Date.now();
    let text = '';
    let ok = false;
    let changed: string[] = [];
    try {
      await this.db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(${LOCK}::int, ${this.project.id}::int)`);
        const store = new MemoryStore(await this.loadState(tx as unknown as Db), this.now).as(caller.name);
        text = fn(store);
        await this.persist(tx as unknown as Db, store, caller.name, via);
        changed = [...store.changes.intents];
      });
      ok = true;
    } catch (err) {
      text = (err as Error).message;
    }
    if (ok) publish({ type: 'changed', project: this.project.id, at: this.now().toISOString(), by: caller.name, via, action, summary: text.split('\n')[0]!.slice(0, 200), intents: changed });
    await this.audit({ caller, via, action, args, ok, result: text, durationMs: Date.now() - started });
    return { ok, text };
  }

  async audit(entry: AuditEntry) {
    await writeAudit(this.db, { ...entry, projectId: this.project.id }, this.now());
  }
}

export interface AuditEntry { caller?: Partial<Caller>; via: Via; action: string; args?: unknown; ok: boolean; result?: string; durationMs?: number; projectId?: number | null }

/** One line of the audit. Without a project it is the hub's own: sign-ins, accounts, projects. */
export async function writeAudit(db: Db, { caller, via, action, args, ok, result, durationMs, projectId }: AuditEntry, now = new Date()) {
  await db.insert(t.audit).values({
    projectId: projectId ?? null, at: now.toISOString(), person: caller?.name ?? null, role: caller?.role ?? null, via, action,
    args: redact(args) as object, ok, result: result ? result.slice(0, 4000) : null, durationMs: durationMs ?? null,
  });
}

const AUDIT_TEXT_LIMIT = 4000;

/** Secrets never reach the audit, and a long text (a meeting transcript) is kept there only by its start. */
function redact(value: unknown): unknown {
  if (typeof value === 'string' && value.length > AUDIT_TEXT_LIMIT) return `${value.slice(0, AUDIT_TEXT_LIMIT)}… [${value.length} caracteres; cortado na auditoria]`;
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redact);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, /token|secret|password|api_?key/i.test(k) ? '[omitido]' : redact(v)]));
}
