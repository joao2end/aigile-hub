// Read-only GitHub client. The product repositories live on GitHub, outside the hub; the hub
// reads them for context (code, commits, pull requests, checks) and never writes to them.
// Uses the REST API with the project's token (or the server's GITHUB_TOKEN): a fine-grained token or a
// GitHub App installation token with read access to contents, pull requests, checks and metadata.

const explain = (status, path, hasToken) => {
  if (status === 401 && !hasToken) return path === '/search/code'
    ? 'a busca de código do GitHub exige um token, mesmo em repositório público. Quem administra o projeto informa um token do GitHub nas integrações do projeto.'
    : 'o GitHub pediu um token para ler este repositório. Quem administra o projeto informa um token do GitHub nas integrações do projeto.';
  if (status === 401) return 'o GitHub recusou o token: ele expirou ou foi revogado. Quem administra o projeto informa um novo nas integrações do projeto.';
  if (status === 403 || status === 429) return `o GitHub negou o acesso a ${path}: falta permissão no token ou o limite de requisições acabou.`;
  if (status === 404) return `o GitHub não encontrou ${path} (ou o token não tem acesso a esse repositório).`;
  return `o GitHub respondeu ${status} em ${path}.`;
};

export function createGitHub({ token, fetch: doFetch = globalThis.fetch, api = 'https://api.github.com' } = {}) {
  async function get(path, params = {}) {
    const url = new URL(api + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    let res;
    try {
      res = await doFetch(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'aigile-hub',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new Error(`não foi possível falar com o GitHub (${err.message}).`);
    }
    if (!res.ok) throw new Error(explain(res.status, path, Boolean(token)));
    return res.json();
  }

  const at = (repo) => `/repos/${repo}`;
  return {
    hasToken: Boolean(token),
    repo: (repo) => get(at(repo)),
    commits: (repo, { sha, since, perPage = 50 } = {}) => get(`${at(repo)}/commits`, { sha, since, per_page: perPage }),
    pulls: (repo, { state = 'all', perPage = 50 } = {}) => get(`${at(repo)}/pulls`, { state, sort: 'updated', direction: 'desc', per_page: perPage }),
    pullFiles: (repo, number) => get(`${at(repo)}/pulls/${number}/files`, { per_page: 100 }),
    pullReviews: (repo, number) => get(`${at(repo)}/pulls/${number}/reviews`, { per_page: 100 }),
    checks: async (repo, sha) => (await get(`${at(repo)}/commits/${sha}/check-runs`, { per_page: 100 })).check_runs ?? [],
    contents: (repo, path, ref) => get(`${at(repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`, { ref }),
    searchCode: async (repo, query) => (await get('/search/code', { q: `${query} repo:${repo}`, per_page: 20 })).items ?? [],
  };
}
