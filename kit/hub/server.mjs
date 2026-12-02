#!/usr/bin/env node
// The Aigile hub: a service of its own, outside every product repository. It keeps the team's
// artifacts in one data folder, reads the code from GitHub and serves the framework's
// procedures (playbooks/), so any assistant that speaks MCP can be the team's medium: nothing
// here depends on one AI product. Five MCP servers, also offered as one:
//   work      the intent queue and the loop (replaces the board)
//   memory    decisions, questions, history and the meetings outside the rites
//   rituals   daily check-in, client conversation, harness review
//   repo      the code as context, read from GitHub
//   client    the client channel (the only server a client token reaches)
//
//   node server.mjs http [--port 8787] [--host 127.0.0.1]   the whole hub at POST /mcp (per role);
//                                                           one server at POST /mcp/<server>
//   node server.mjs stdio                                   the whole hub over stdio (one machine)
//   node server.mjs <work|memory|rituals|repo|client>       one server over stdio
//   node server.mjs token <name>                            new access token for a person
//   node server.mjs check                                   checks the config and GitHub access
//   node server.mjs demo [--port 8788]                      a demo hub with a simulated week and the
//                                                           study panel at /painel (lib/panel.mjs)
// `http` also serves the study panel at /painel, for team tokens.
//
// Environment: AIGILE_DIR (data folder, default ./data beside this file), AIGILE_CONFIG
// (default ./hub.config.json beside this file), AIGILE_PLAYBOOKS (default ./playbooks beside this
// file), GITHUB_TOKEN (read access to the repositories),
// AIGILE_PERSON (who is acting, in stdio mode), AIGILE_ALLOWED_ORIGINS (comma-separated browser
// origins allowed over HTTP), AIGILE_NOW (fixes the clock, for tests).
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ACCESS, issueToken, loadConfig } from './lib/config.mjs';
import { createGitHub } from './lib/github.mjs';
import { createHttpServer } from './lib/http.mjs';
import { createDemo, PANEL_HTML, panelState } from './lib/panel.mjs';
import { asPrompts, loadPlaybooks, playbooksFor, playbookTool } from './lib/playbooks.mjs';
import { createHandler, serveStdio } from './lib/rpc.mjs';
import { samePerson, Store } from './lib/store.mjs';
import { clientTools } from './lib/tools-client.mjs';
import { memoryTools } from './lib/tools-memory.mjs';
import { repoTools } from './lib/tools-repo.mjs';
import { ritualTools } from './lib/tools-rituals.mjs';
import { workTools } from './lib/tools-work.mjs';

export const VERSION = '4.2.0';
const here = (file) => fileURLToPath(new URL(file, import.meta.url));

const RULES = 'Regras do Aigile: a IA prepara, registra e consulta; quem decide, aprova e aceita são pessoas. Nunca registre um agente como responsável, aprovador ou autor de decisão. Ao responder com dados do hub, cite o registro de origem. Se não há registro, diga que não há.';

export const SERVERS = {
  work: { tools: workTools, instructions: `Fila de intenções e laço do Aigile. Use status no lugar de um quadro. ${RULES}` },
  memory: { tools: memoryTools, instructions: `Memória do time no Aigile: decisões, dúvidas, histórico e as reuniões fora dos ritos, com o que saiu delas (decisões, dúvidas, pendências e intenções). Registre toda decisão tomada em conversa. ${RULES}` },
  rituals: { tools: ritualTools, instructions: `Check-in diário, Conversa com o cliente e Revisão do harness do Aigile. ${RULES}` },
  repo: { tools: repoTools, instructions: `O código como contexto no Aigile: os repositórios ficam no GitHub e o hub só lê. Uma intenção se liga ao código pelo id dela no nome do ramo, no título do pull request ou na mensagem do commit. ${RULES}` },
  client: { tools: clientTools, instructions: `Canal do cliente no Aigile. Você atende o cliente do projeto, em linguagem de negócio. Comece por my_panel. Registre só o que o cliente disse; aceite, recusa e confirmação exigem que ele diga isso de forma explícita. Não prometa prazo: informe o estado do item e o ritmo observado. O cliente não vê o histórico interno do time e não muda a ordem da fila. ${RULES}` },
};

export function createStore(env = process.env) {
  const now = env.AIGILE_NOW ? () => new Date(env.AIGILE_NOW) : () => new Date();
  return new Store(env.AIGILE_DIR ?? here('./data'), now);
}

/** Everything the tools need: the store, the config, the GitHub client and the playbooks. */
export function createContext(env = process.env, overrides = {}) {
  const configPath = env.AIGILE_CONFIG ?? here('./hub.config.json');
  return { store: createStore(env), config: loadConfig(configPath), configPath, github: createGitHub({ token: env.GITHUB_TOKEN }), playbooks: loadPlaybooks(env.AIGILE_PLAYBOOKS ?? here('./playbooks')), ...overrides };
}

const TEAM = `Hub do Aigile: a fila e o laço de intenção (use status no lugar de um quadro), a memória do time (registre toda decisão tomada em conversa), os encontros e o código, lido do GitHub. Os procedimentos do framework ficam no hub: antes de conduzir check-in, intenção, construção, verificação, Conversa com o cliente, Revisão do harness ou o registro de uma reunião fora dos ritos (roteiro meeting, que recebe a transcrição ou o relato), chame playbook com o nome do roteiro e siga o texto. ${RULES}`;

/**
 * What one handler offers: `kind` is one server, or 'all' for every server the caller's role
 * reaches (a caller the hub does not know is treated as the team, which is the stdio case).
 * The playbooks go with the whole hub and with `work`, so a client that connects the servers one
 * by one sees them once.
 */
export function serverFor(ctx, kind, person) {
  if (kind !== 'all' && !SERVERS[kind]) return undefined;
  const role = person?.role ?? 'team';
  const store = person ? ctx.store.as(person.name) : ctx.store;
  const kinds = kind === 'all' ? ACCESS[role] : [kind];
  const playbooks = kind === 'all' || kind === 'work' ? playbooksFor(ctx.playbooks ?? [], role) : [];
  const tools = kinds.flatMap((k) => SERVERS[k].tools(store, ctx));
  if (playbooks.length) tools.push(playbookTool(playbooks));
  const base = kind !== 'all' ? SERVERS[kind].instructions : role === 'client' ? SERVERS.client.instructions : TEAM;
  // The hub knows the caller from the token; telling the assistant spares asking the person who they are.
  const who = person?.name ? ` Quem está conectado: ${person.name} (${role === 'client' ? 'cliente' : 'time'}). O hub preenche esse nome nas ferramentas; não pergunte quem é.` : '';
  const instructions = `${base}${who}`;
  return { name: kind === 'all' ? 'aigile' : `aigile-${kind}`, version: VERSION, instructions, tools, prompts: asPrompts(playbooks), person: person?.name };
}

/** The JSON-RPC handler of one server (or of the whole hub), for one caller when the caller is known. */
export function handlerFor(ctx, kind, person) {
  const server = serverFor(ctx, kind, person);
  return server && createHandler(server);
}

async function check(ctx) {
  console.log(`Hub: ${ctx.config.name}`);
  console.log(`Dados: ${ctx.store.dir}`);
  console.log(`Roteiros: ${ctx.playbooks.map((p) => p.name).join(', ') || 'nenhum'}`);
  console.log(`Pessoas: ${ctx.config.people.map((p) => `${p.name} (${p.role}${p.token_sha256 ? '' : ', sem token'})`).join(', ') || 'nenhuma cadastrada'}`);
  let failed = false;
  if (!ctx.config.repositories.length) console.log('Repositórios: nenhum conectado.');
  if (ctx.config.repositories.length && !ctx.github.hasToken) console.log('Aviso: GITHUB_TOKEN não definido; só repositórios públicos serão lidos, com limite baixo de requisições.');
  for (const r of ctx.config.repositories) {
    try {
      const info = await ctx.github.repo(r.github);
      console.log(`Repositório ${r.id}: ${r.github} · ramo principal ${r.branch ?? info.default_branch} · ${info.private ? 'privado' : 'público'}`);
    } catch (err) {
      failed = true;
      console.log(`Repositório ${r.id}: ${r.github} · FALHOU: ${err.message}`);
    }
  }
  return failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const usage = () => {
    console.error(`Uso: node server.mjs http [--port 8787] [--host 127.0.0.1] | demo [--port 8788] | stdio | <${Object.keys(SERVERS).join('|')}> | token <nome> | check`);
    process.exit(2);
  };
  try {
    if (command === 'http') {
      const { values } = parseArgs({ args: rest, options: { port: { type: 'string', default: '8787' }, host: { type: 'string', default: '127.0.0.1' } } });
      const ctx = createContext();
      if (!ctx.config.people.some((p) => p.token_sha256)) {
        console.error('Ninguém tem token. Cadastre as pessoas em hub.config.json e rode: node server.mjs token <nome>');
        process.exit(1);
      }
      const allowedOrigins = (process.env.AIGILE_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const panel = { html: PANEL_HTML, state: () => panelState(ctx.store, ctx.config) };
      createHttpServer({ config: ctx.config, handlerFor: (kind, person) => handlerFor(ctx, kind, person), allowedOrigins, panel })
        .listen(Number(values.port), values.host, () => console.error(`Hub Aigile em http://${values.host}:${values.port}/mcp · painel em /painel`));
    } else if (command === 'demo') {
      const { values } = parseArgs({ args: rest, options: { port: { type: 'string', default: '8788' } } });
      const demo = createDemo();
      const ctx = createContext(process.env, { store: demo.store, config: demo.config, configPath: undefined });
      const panel = { html: PANEL_HTML, state: () => panelState(ctx.store, ctx.config), demo };
      // Demo tokens are handed to the page, so the demo only listens on this machine.
      createHttpServer({ config: ctx.config, handlerFor: (kind, person) => handlerFor(ctx, kind, person), panel })
        .listen(Number(values.port), '127.0.0.1', () => console.error(`Demonstração do hub Aigile em http://127.0.0.1:${values.port}/painel (dados em ${demo.folder})`));
    } else if (command === 'token') {
      if (!rest[0]) usage();
      const ctx = createContext();
      const token = issueToken(ctx.configPath, rest.join(' '));
      const person = loadConfig(ctx.configPath).people.find((p) => p.name.toLowerCase() === rest.join(' ').toLowerCase());
      console.log(`Token de ${rest.join(' ')} (mostrado só agora; o hub guarda apenas o hash):\n${token}`);
      if (person) console.log(`Este token alcança: ${ACCESS[person.role].join(', ')}. Endereço para o assistente: <endereço do hub>/mcp`);
    } else if (command === 'check') {
      process.exit(await check(createContext()));
    } else if (command === 'stdio' || SERVERS[command]) {
      const ctx = createContext();
      const name = process.env.AIGILE_PERSON;
      const known = ctx.config.people.find((p) => samePerson(p.name, name));
      serveStdio(serverFor(ctx, command === 'stdio' ? 'all' : command, name ? { name, role: known?.role ?? 'team' } : undefined));
    } else usage();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
