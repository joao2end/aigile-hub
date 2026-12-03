// aigile-repo: the code as context. The product repositories live on GitHub; the hub reads them
// (commits, pull requests, checks, files) and links them to intents by the intent id written in
// the branch name, the pull request title or the commit message. Nothing here writes to GitHub.
import { schema, str } from './rpc.mjs';
import { buildLedger, commitFromMessage } from '../tools/ai-ledger.mjs';
import { REPO_EVIDENCE_MARK as EVIDENCE_MARK } from './tools-work.mjs';

const bullets = (xs) => xs.map((x) => `- ${x}`).join('\n');
const firstLine = (s = '') => s.split('\n')[0];
const day = (iso = '') => iso.slice(0, 10);
const MAX_FILE_CHARS = 20000;

/** "I-007" also matches "i-007", "I_007" and "i007", but not "I-0071". */
export const mentions = (id) => {
  const [, digits] = /^I-(\d+)$/i.exec(id) ?? [];
  const re = digits ? new RegExp(`(^|[^A-Za-z0-9])I[-_ ]?${digits}(?![0-9])`, 'i') : null;
  return (text) => Boolean(re && re.test(text ?? ''));
};
const intentIds = (text = '') => [...new Set([...text.matchAll(/(?:^|[^A-Za-z0-9])I[-_ ]?(\d{3,})(?![0-9])/gi)].map((m) => `I-${m[1]}`))];

function summarizeChecks(runs) {
  if (!runs.length) return 'sem checagens automáticas';
  const done = runs.filter((r) => r.status === 'completed');
  const failed = done.filter((r) => !['success', 'neutral', 'skipped'].includes(r.conclusion));
  const running = runs.length - done.length;
  const parts = [`${done.length - failed.length} de ${runs.length} passaram`];
  if (failed.length) parts.push(`falharam: ${failed.map((r) => r.name).join(', ')}`);
  if (running) parts.push(`${running} em andamento`);
  return parts.join(' · ');
}

function summarizeReviews(reviews) {
  const last = new Map(); // the latest review of each person is the one that counts
  for (const r of reviews) if (r.state !== 'COMMENTED' && r.user?.login) last.set(r.user.login, r.state);
  const by = (state) => [...last].filter(([, s]) => s === state).map(([login]) => login);
  const parts = [];
  if (by('APPROVED').length) parts.push(`aprovado no GitHub por ${by('APPROVED').join(', ')}`);
  if (by('CHANGES_REQUESTED').length) parts.push(`mudanças pedidas por ${by('CHANGES_REQUESTED').join(', ')}`);
  return parts.join(' · ') || 'sem revisão no GitHub';
}

const prState = (pr) => (pr.merged_at ? `integrado em ${day(pr.merged_at)}` : pr.state === 'closed' ? 'fechado sem integrar' : pr.draft ? 'aberto (rascunho)' : 'aberto');

export function repoTools(store, { config, github } = {}) {
  const repositories = config?.repositories ?? [];
  const need = () => {
    if (!repositories.length) throw new Error('Nenhum repositório conectado a este projeto. Quem administra o projeto cadastra os repositórios na página Projeto e pessoas do hub (num hub sem banco, em repositories de hub.config.json).');
    if (!github) throw new Error('O hub está sem acesso ao GitHub.');
  };
  const pick = (id) => {
    need();
    if (!id && repositories.length === 1) return repositories[0];
    const found = repositories.find((r) => r.id === id || r.github === id);
    if (!found) throw new Error(`Informe o repositório (repo). Conectados: ${repositories.map((r) => r.id).join(', ')}.`);
    return found;
  };

  /** Pull requests and main-branch commits that cite the intent, in every connected repository. */
  async function intentCode(intent) {
    need();
    const cites = mentions(intent.id);
    const out = [];
    for (const r of repositories) {
      const pulls = (await github.pulls(r.github)).filter((p) => cites(p.title) || cites(p.head?.ref)).slice(0, 5);
      const prs = [];
      for (const p of pulls) {
        const [files, reviews, checks] = await Promise.all([github.pullFiles(r.github, p.number), github.pullReviews(r.github, p.number), github.checks(r.github, p.head.sha)]);
        prs.push({ pr: p, files, reviews, checks });
      }
      const since = intent.started || intent.created;
      const commits = (await github.commits(r.github, { sha: r.branch, since: since ? `${since}T00:00:00Z` : undefined })).filter((c) => cites(c.commit.message));
      out.push({ repo: r, prs, commits });
    }
    return out;
  }

  function renderIntentCode(intent, found) {
    const lines = [`# Código de ${intent.id} ${intent.title}`, ''];
    let any = false;
    for (const { repo, prs, commits } of found) {
      if (!prs.length && !commits.length) continue;
      any = true;
      lines.push(`## ${repo.github}`);
      for (const { pr, files, reviews, checks } of prs) {
        const plus = files.reduce((n, f) => n + f.additions, 0);
        const minus = files.reduce((n, f) => n + f.deletions, 0);
        lines.push(
          `- Pull request #${pr.number} "${pr.title}" · ${prState(pr)} · ramo ${pr.head.ref} · por ${pr.user?.login ?? '?'}`,
          `  checagens: ${summarizeChecks(checks)}`,
          `  revisão: ${summarizeReviews(reviews)}`,
          `  arquivos (${files.length}, +${plus} −${minus}): ${files.slice(0, 12).map((f) => f.filename).join(', ')}${files.length > 12 ? ', ...' : ''}`,
          `  ${pr.html_url}`,
        );
        if (plus + minus > 400) lines.push('  Atenção: mais de 400 linhas alteradas; a leitura humana deixa de ser atenta.');
      }
      if (commits.length) lines.push(`- Commits no ramo principal: ${commits.map((c) => `${c.sha.slice(0, 7)} ${firstLine(c.commit.message)} (${c.commit.author?.name ?? '?'}, ${day(c.commit.author?.date)})`).join('; ')}`);
      lines.push('');
    }
    if (!any) lines.push(`Nenhum pull request, ramo ou commit cita ${intent.id}. Convenção do time: o id da intenção no nome do ramo ou no título do pull request.`);
    return lines.join('\n');
  }

  return [
    {
      name: 'repositories',
      description: 'Lista os repositórios de código conectados ao hub, com descrição, ramo principal e data do último envio. Os repositórios ficam no GitHub; o hub só lê.',
      inputSchema: schema({}),
      handler: async () => {
        need();
        const rows = [];
        for (const r of repositories) {
          const info = await github.repo(r.github);
          rows.push(`${r.id}: ${r.github} · ramo principal ${r.branch ?? info.default_branch} · último envio ${day(info.pushed_at)}${info.description ? ` · ${info.description}` : ''}`);
        }
        return bullets(rows);
      },
    },
    {
      name: 'intent_code',
      description: 'Liga uma intenção ao código: os pull requests, ramos e commits que citam o id dela, com o estado das checagens automáticas, as revisões e os arquivos alterados. Use ao verificar um item ou para responder "em que pé está o código de I-007?".',
      inputSchema: schema({ id: str('Id da intenção, por exemplo I-007.') }, ['id']),
      handler: async ({ id }) => {
        const intent = store.intent(id);
        return renderIntentCode(intent, await intentCode(intent));
      },
    },
    {
      name: 'collect_evidence',
      description: 'Grava na seção "Evidência" da intenção o que o repositório mostra: pull request, checagens e revisões. Complementa a evidência escrita por quem construiu (qual teste cobre cada exemplo de aceite); não a substitui e não aprova nada.',
      actor: 'by',
      inputSchema: schema({ id: str('Id da intenção.'), by: str('Quem está registrando.') }, ['id', 'by']),
      handler: async ({ id }) => {
        const intent = store.intent(id);
        if (!['building', 'verifying'].includes(intent.status)) throw new Error(`${intent.id} está em ${intent.status}; a evidência é colhida em building ou verifying.`);
        const prs = (await intentCode(intent)).flatMap(({ repo, prs: list }) => list.map((x) => ({ repo, ...x })));
        if (!prs.length) throw new Error(`Nenhum pull request cita ${intent.id}. Ponha o id no nome do ramo ou no título do pull request.`);
        const block = [`${EVIDENCE_MARK} (lido em ${store.today()})`, ...prs.map(({ repo, pr, reviews, checks }) => `- ${repo.github}#${pr.number} · ${prState(pr)} · checagens: ${summarizeChecks(checks)} · ${summarizeReviews(reviews)} · ${pr.html_url}`)].join('\n');
        const fresh = store.intent(id); // re-read: the calls to GitHub took time
        const written = (fresh.sections['Evidência'] ?? '').split(EVIDENCE_MARK)[0].trim();
        fresh.sections['Evidência'] = [written, block].filter(Boolean).join('\n\n');
        store.saveIntent(fresh);
        return `Evidência do repositório gravada em ${fresh.id} (${fresh.file}).\n${block}`;
      },
    },
    {
      name: 'repo_activity',
      description: 'O que aconteceu no código: commits recentes do ramo principal e pull requests abertos, cada um com a intenção que cita. Mostra também trabalho que não cita intenção nenhuma.',
      inputSchema: schema({ repo: str('Id do repositório, se houver mais de um.'), since: str('A partir desta data (AAAA-MM-DD). Padrão: 7 dias atrás.') }),
      handler: async ({ repo, since }) => {
        const r = pick(repo);
        const from = since ?? new Date(store.now().getTime() - 7 * 864e5).toISOString().slice(0, 10);
        const [commits, pulls] = await Promise.all([github.commits(r.github, { sha: r.branch, since: `${from}T00:00:00Z` }), github.pulls(r.github, { state: 'open' })]);
        const tag = (text) => { const ids = intentIds(text); return ids.length ? ids.join(', ') : 'sem intenção'; };
        const loose = pulls.filter((p) => !intentIds(`${p.title} ${p.head?.ref}`).length);
        return [
          `# ${r.github} desde ${from}`, '',
          `## Pull requests abertos (${pulls.length})`, bullets(pulls.map((p) => `#${p.number} "${p.title}" · ${tag(`${p.title} ${p.head?.ref}`)} · ${prState(p)} · por ${p.user?.login ?? '?'} · atualizado em ${day(p.updated_at)}`)) || 'Nenhum.', '',
          `## Commits no ramo principal (${commits.length})`, bullets(commits.map((c) => `${c.sha.slice(0, 7)} ${day(c.commit.author?.date)} · ${firstLine(c.commit.message)} · ${tag(c.commit.message)} · ${c.commit.author?.name ?? '?'}`)) || 'Nenhum.', '',
          loose.length ? `Trabalho fora da fila: ${loose.length} pull request(s) aberto(s) não citam intenção (${loose.map((p) => `#${p.number}`).join(', ')}).` : 'Todo pull request aberto cita uma intenção.',
        ].join('\n');
      },
    },
    {
      name: 'read_file',
      description: 'Lê um arquivo ou lista uma pasta de um repositório conectado, no ramo principal ou em outro ramo. Use para dar contexto do código ao escrever ou verificar uma intenção.',
      inputSchema: schema({ path: str('Caminho do arquivo ou da pasta ("" para a raiz).'), repo: str('Id do repositório, se houver mais de um.'), ref: str('Ramo, tag ou commit. Padrão: ramo principal.') }, []),
      handler: async ({ path = '', repo, ref }) => {
        const r = pick(repo);
        const data = await github.contents(r.github, path.replace(/^\/+/, ''), ref ?? r.branch);
        if (Array.isArray(data)) return [`# ${r.github}/${path}`, bullets(data.map((e) => `${e.type === 'dir' ? `${e.path}/` : e.path}`))].join('\n');
        if (data.encoding !== 'base64' || !data.content) return `${data.path}: arquivo grande ou binário (${data.size} bytes); não foi lido.`;
        const text = Buffer.from(data.content, 'base64').toString('utf8');
        const cut = text.length > MAX_FILE_CHARS;
        return `# ${r.github}/${data.path}${ref ? ` @ ${ref}` : ''}\n\n${cut ? text.slice(0, MAX_FILE_CHARS) : text}${cut ? `\n\n[cortado: o arquivo tem ${text.length} caracteres]` : ''}`;
      },
    },
    {
      name: 'search_code',
      description: 'Procura palavras no código do ramo principal de um repositório conectado e devolve os arquivos em que aparecem.',
      inputSchema: schema({ query: str('Palavras a procurar.'), repo: str('Id do repositório, se houver mais de um.') }, ['query']),
      handler: async ({ query, repo }) => {
        const r = pick(repo);
        const items = await github.searchCode(r.github, query);
        return items.length ? bullets(items.map((i) => `${i.path} · ${i.html_url}`)) : `Nada encontrado em ${r.github} para "${query}".`;
      },
    },
  ];
}

/** AI ledger problems of the main branch of every connected repository since a date. */
export async function ledgerFromGitHub({ config, github }, since) {
  const repositories = config?.repositories ?? [];
  if (!repositories.length || !github) return null;
  const problems = [];
  for (const r of repositories) {
    const commits = await github.commits(r.github, { sha: r.branch, since: `${since}T00:00:00Z`, perPage: 100 });
    const parsed = commits.map((c) => commitFromMessage({ hash: c.sha.slice(0, 7), date: day(c.commit.author?.date), author: c.commit.author?.name ?? '?', message: c.commit.message }));
    for (const e of buildLedger(parsed)) if (e.problems.length) problems.push(`${r.github} ${e.hash} ${e.subject}: ${e.problems.join('; ')}`);
  }
  return problems;
}
