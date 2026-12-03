import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGitHub } from '../hub/lib/github.mjs';
import { Store } from '../hub/lib/store.mjs';
import { mentions, repoTools } from '../hub/lib/tools-repo.mjs';
import { ritualTools } from '../hub/lib/tools-rituals.mjs';
import { workTools } from '../hub/lib/tools-work.mjs';

const REPO = 'acme/loja';
const EXAMPLES = ['Dado A, quando B, então C', 'Dado D, quando E, então erro F'];

/** A fake GitHub REST API: answers from a table of path -> JSON and records what was asked. */
function fakeFetch(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: new URL(url), headers: init.headers });
    const key = Object.keys(routes).find((k) => new URL(url).pathname === k);
    if (!key) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => routes[key] };
  };
  return { fetch, calls };
}

const ROUTES = {
  [`/repos/${REPO}`]: { default_branch: 'main', pushed_at: '2026-11-25T10:00:00Z', description: 'Loja de tarefas', private: true },
  [`/repos/${REPO}/pulls`]: [
    { number: 12, title: 'Cancelar pedido', state: 'open', draft: false, merged_at: null, updated_at: '2026-11-25T10:00:00Z', head: { ref: 'i-001-cancelar-pedido', sha: 'abc1234def' }, user: { login: 'bianca-s' }, html_url: 'https://github.com/acme/loja/pull/12' },
    { number: 13, title: 'Ajuste no rodapé', state: 'open', draft: true, merged_at: null, updated_at: '2026-11-24T10:00:00Z', head: { ref: 'rodape', sha: 'fff0000' }, user: { login: 'rafael-l' }, html_url: 'https://github.com/acme/loja/pull/13' },
    { number: 9, title: 'I-0012 outra coisa', state: 'closed', draft: false, merged_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', head: { ref: 'x', sha: 'eee1111' }, user: { login: 'rafael-l' }, html_url: 'https://github.com/acme/loja/pull/9' },
  ],
  [`/repos/${REPO}/pulls/12/files`]: [{ filename: 'src/cancel.ts', additions: 80, deletions: 5 }, { filename: 'test/cancel.test.ts', additions: 60, deletions: 0 }],
  [`/repos/${REPO}/pulls/12/reviews`]: [{ user: { login: 'rafael-l' }, state: 'CHANGES_REQUESTED' }, { user: { login: 'rafael-l' }, state: 'APPROVED' }, { user: { login: 'aline-p' }, state: 'COMMENTED' }],
  [`/repos/${REPO}/commits/abc1234def/check-runs`]: { check_runs: [{ name: 'test', status: 'completed', conclusion: 'success' }, { name: 'lint', status: 'completed', conclusion: 'failure' }, { name: 'e2e', status: 'in_progress', conclusion: null }] },
  [`/repos/${REPO}/commits`]: [
    { sha: '1111111aaaa', commit: { message: 'feat: cancelar pedido (I-001)\n\nAI-Assisted: aigile-builder\nAccountable: Bianca Souza', author: { name: 'Bianca Souza', date: '2026-11-25T09:00:00Z' } } },
    { sha: '2222222bbbb', commit: { message: 'chore: dependências', author: { name: 'Rafael Lima', date: '2026-11-24T09:00:00Z' } } },
  ],
  [`/repos/${REPO}/contents/src/cancel.ts`]: { path: 'src/cancel.ts', encoding: 'base64', size: 30, content: Buffer.from('export const cancel = () => 1;').toString('base64') },
  [`/repos/${REPO}/contents/src`]: [{ type: 'file', path: 'src/cancel.ts' }, { type: 'dir', path: 'src/lib' }],
  '/search/code': { items: [{ path: 'src/cancel.ts', html_url: 'https://github.com/acme/loja/blob/main/src/cancel.ts' }] },
};

function hub() {
  const store = new Store(mkdtempSync(join(tmpdir(), 'aigile-github-')), () => new Date('2026-11-25T12:00:00Z'));
  const { fetch, calls } = fakeFetch(ROUTES);
  const ctx = { store, config: { name: 'Loja', repositories: [{ id: 'loja', github: REPO, branch: 'main' }], people: [] }, github: createGitHub({ token: 'secret-token', fetch }) };
  const tools = Object.fromEntries([...workTools(store, ctx), ...ritualTools(store, ctx), ...repoTools(store, ctx)].map((t) => [t.name, t.handler]));
  return { store, tools, calls };
}

test('repo: an intent id is recognized in branch names, titles and messages', () => {
  const cites = mentions('I-001');
  for (const text of ['I-001 cancelar', 'i-001-cancelar-pedido', 'feat: x (I-001)', 'feature/i001', 'I_001']) assert.ok(cites(text), text);
  for (const text of ['I-0012 outra', 'AI-001', 'cancelar pedido', undefined]) assert.ok(!cites(text), String(text));
});

test('repo: the hub reads GitHub for context and links the code to the intent', async () => {
  const { store, tools, calls } = hub();
  tools.create_intent({ title: 'Cancelar pedido', requested_by: 'Marta', problem: 'p', examples: EXAMPLES, by: 'Aline' });
  tools.set_status({ id: 'I-001', status: 'ready', by: 'Aline' });
  tools.set_status({ id: 'I-001', status: 'building', by: 'Bianca' });

  assert.match(await tools.repositories({}), /loja: acme\/loja · ramo principal main · último envio 2026-11-25 · Loja de tarefas/);

  const code = await tools.intent_code({ id: 'I-001' });
  assert.match(code, /Pull request #12 "Cancelar pedido" · aberto · ramo i-001-cancelar-pedido · por bianca-s/);
  assert.match(code, /checagens: 1 de 3 passaram · falharam: lint · 1 em andamento/);
  assert.match(code, /revisão: aprovado no GitHub por rafael-l/);
  assert.match(code, /arquivos \(2, \+140 −5\): src\/cancel\.ts, test\/cancel\.test\.ts/);
  assert.match(code, /Commits no ramo principal: 1111111 feat: cancelar pedido \(I-001\) \(Bianca Souza, 2026-11-25\)/);
  assert.doesNotMatch(code, /#9|#13/);

  // The repository facts are added to the evidence without erasing what the builder wrote.
  tools.set_status({ id: 'I-001', status: 'verifying', by: 'Bianca', evidence: 'test/cancel.test.ts: 2 testes, 2 passaram.' });
  await tools.collect_evidence({ id: 'I-001', by: 'Bianca' });
  await tools.collect_evidence({ id: 'I-001', by: 'Bianca' });
  const evidence = store.intent('I-001').sections['Evidência'];
  assert.match(evidence, /^test\/cancel\.test\.ts: 2 testes, 2 passaram\.\n\n### Do repositório \(lido em 2026-11-25\)\n- acme\/loja#12 · aberto · checagens: 1 de 3 passaram/);
  assert.equal(evidence.split('### Do repositório').length, 2);
  // Rewriting the evidence (back to building and again to verifying) keeps the block from the repository.
  tools.set_status({ id: 'I-001', status: 'building', by: 'Bianca', reason: 'achado' });
  tools.set_status({ id: 'I-001', status: 'verifying', by: 'Bianca', evidence: 'test/cancel.test.ts: 3 testes, 3 passaram.' });
  assert.match(store.intent('I-001').sections['Evidência'], /^test\/cancel\.test\.ts: 3 testes, 3 passaram\.\n\n### Do repositório \(lido em 2026-11-25\)\n- acme\/loja#12/);

  const activity = await tools.repo_activity({});
  assert.match(activity, /#12 "Cancelar pedido" · I-001 · aberto/);
  assert.match(activity, /#13 "Ajuste no rodapé" · sem intenção · aberto \(rascunho\)/);
  assert.match(activity, /Trabalho fora da fila: 1 pull request\(s\) aberto\(s\) não citam intenção \(#13\)/);
  assert.match(activity, /2222222 2026-11-24 · chore: dependências · sem intenção · Rafael Lima/);

  assert.match(await tools.read_file({ path: 'src/cancel.ts' }), /export const cancel = \(\) => 1;/);
  assert.match(await tools.read_file({ path: 'src' }), /- src\/cancel\.ts\n- src\/lib\//);
  assert.match(await tools.search_code({ query: 'cancel' }), /src\/cancel\.ts · https:\/\/github\.com/);
  await assert.rejects(() => tools.read_file({ path: 'nada.ts' }), /não encontrou/);

  // The AI ledger of the harness review comes from the commits on GitHub.
  assert.match(await tools.harness_review_data({ since: '2026-11-20' }), /Pendências do Registro de IA\n- acme\/loja 1111111 feat: cancelar pedido \(I-001\): sem aprovação humana/);

  // Only reads, authenticated, to the configured repository.
  assert.ok(calls.length > 10);
  for (const c of calls) {
    assert.equal(c.headers.Authorization, 'Bearer secret-token');
    assert.equal(c.url.origin, 'https://api.github.com');
    assert.ok(c.url.pathname.startsWith(`/repos/${REPO}`) || c.url.pathname === '/search/code');
  }
  assert.equal(calls.find((c) => c.url.pathname === '/search/code').url.searchParams.get('q'), `cancel repo:${REPO}`);
});

test('repo: a 401 from GitHub says whether a token is missing or was refused', async () => {
  const unauthorized = async () => new Response('{}', { status: 401 });
  const without = createGitHub({ fetch: unauthorized });
  await assert.rejects(() => without.searchCode(REPO, 'x'), /busca de código do GitHub exige um token, mesmo em repositório público/);
  await assert.rejects(() => without.repo(REPO), /pediu um token para ler este repositório/);
  await assert.rejects(() => createGitHub({ token: 'velho', fetch: unauthorized }).repo(REPO), /recusou o token: ele expirou ou foi revogado/);
});

test('repo: with no repository connected the tools say so', async () => {
  const store = new Store(mkdtempSync(join(tmpdir(), 'aigile-github-')));
  const tools = Object.fromEntries(repoTools(store, { config: { repositories: [], people: [] } }).map((t) => [t.name, t.handler]));
  await assert.rejects(() => tools.repositories({}), /Nenhum repositório conectado/);
  const rituals = Object.fromEntries(ritualTools(store, {}).map((t) => [t.name, t.handler]));
  assert.match(await rituals.harness_review_data({}), /Nenhum repositório conectado ao hub/);
});
