// The framework's procedures ("roteiros"), kept in the hub so that no assistant needs files of
// its own: playbooks/*.md, one per step of the loop and per rite, plus the briefs of the builder
// and verifier agents. Every MCP client gets them two ways: as MCP prompts (clients that show
// prompts list them as commands) and through the `playbook` tool (every client has tools).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { schema, str } from './rpc.mjs';

const PREFIX = 'aigile-';
export const bare = (name) => String(name ?? '').trim().toLowerCase().replace(/^\//, '').replace(PREFIX, '');

/** A playbook file: "---", `key: value` lines, "---", then the text. `{{input}}` is what the person said. */
export function parsePlaybook(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!m) throw new Error('roteiro sem cabeçalho');
  const head = Object.fromEntries(m[1].split(/\r?\n/).filter(Boolean).map((line) => {
    const i = line.indexOf(':');
    return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
  }));
  if (!head.name || !head.description) throw new Error('roteiro sem name ou description');
  return { name: head.name, description: head.description, argument: head.argument, roles: (head.roles ?? 'team').split(',').map((r) => r.trim()), body: m[2].trim() };
}

export function loadPlaybooks(dir) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => {
    try {
      return parsePlaybook(readFileSync(join(dir, f), 'utf8'));
    } catch (err) {
      throw new Error(`${join(dir, f)}: ${err.message}`);
    }
  });
}

export const playbooksFor = (playbooks, role) => playbooks.filter((p) => p.roles.includes(role));

export const render = (playbook, input) => playbook.body.replaceAll('{{input}}', String(input ?? '').trim() || '(nada informado; pergunte à pessoa)');

/** MCP prompts: the same texts, for clients that list prompts as commands. */
export function asPrompts(playbooks) {
  return playbooks.map((p) => ({
    name: `${PREFIX}${p.name}`,
    description: p.description,
    arguments: p.argument ? [{ name: 'input', description: p.argument, required: false }] : [],
    text: (args = {}) => render(p, args.input),
  }));
}

/** The `playbook` tool: the list without a name, the text with one. */
export function playbookTool(playbooks) {
  const names = playbooks.map((p) => p.name);
  return {
    name: 'playbook',
    description: `Roteiros do Aigile, guardados no hub. Sem name: lista os roteiros. Com name (${names.join(', ')}): devolve o roteiro para você seguir. Chame antes de conduzir um passo do laço ou um encontro.`,
    inputSchema: schema({ name: str('Nome do roteiro.'), input: str('O que a pessoa pediu ou informou (por exemplo, o id da intenção).') }),
    handler: ({ name, input }) => {
      if (!name) return `Roteiros do Aigile:\n${playbooks.map((p) => `- ${p.name}: ${p.description}${p.argument ? ` (recebe: ${p.argument})` : ''}`).join('\n')}`;
      const found = playbooks.find((p) => p.name === bare(name));
      if (!found) throw new Error(`Roteiro desconhecido: ${name}. Existem: ${names.join(', ')}.`);
      return render(found, input);
    },
  };
}
