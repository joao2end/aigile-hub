// GitHub, live: the repositories send webhooks (pull_request, push, check_run, check_suite) and
// the hub links what they report to intents by the id in the branch name, the pull request title
// or the commit message (I-007). The hub only receives; it never writes to GitHub.
import { and, eq, or } from 'drizzle-orm';
import type { Db } from './db.ts';
import * as t from './schema.ts';

export const INTENT_ID = /\bI-\d{3,}\b/gi;
export const idsIn = (...texts: (string | undefined | null)[]) =>
  [...new Set(texts.flatMap((s) => [...String(s ?? '').matchAll(INTENT_ID)].map((m) => m[0].toUpperCase())))];

export const HANDLED = ['pull_request', 'push', 'check_run', 'check_suite', 'ping'];

type Link = Omit<typeof t.githubLinks.$inferInsert, 'projectId'>;

/** Links one webhook payload describes for one project. Checks are linked through the commit they ran on. */
export async function linksFrom(db: Db, event: string, p: any, projectId: number): Promise<Link[]> {
  const repo = p.repository?.full_name ?? '';
  const now = new Date().toISOString();
  if (event === 'pull_request' && p.pull_request) {
    const pr = p.pull_request;
    const state = pr.merged_at ? 'merged' : pr.draft ? 'draft' : pr.state;
    return idsIn(pr.title, pr.head?.ref, pr.body?.slice(0, 2000)).map((intentId) => ({
      intentId, repo, kind: 'pr' as const, ref: String(pr.number), sha: pr.head?.sha ?? null, title: pr.title, url: pr.html_url,
      state, author: pr.user?.login ?? null, at: pr.updated_at ?? now,
    }));
  }
  if (event === 'push') {
    const branchIds = idsIn(String(p.ref ?? '').replace('refs/heads/', ''));
    return (p.commits ?? []).flatMap((c: any) => [...new Set([...idsIn(c.message), ...branchIds])].map((intentId) => ({
      intentId, repo, kind: 'commit' as const, ref: c.id, sha: c.id, title: String(c.message).split('\n')[0]!.slice(0, 200), url: c.url,
      state: p.ref?.replace('refs/heads/', '') ?? null, author: c.author?.username ?? c.author?.name ?? null, at: c.timestamp ?? now,
    })));
  }
  if (event === 'check_run' || event === 'check_suite') {
    const run = p.check_run ?? p.check_suite;
    const sha = run?.head_sha;
    if (!sha) return [];
    const branch = run.check_suite?.head_branch ?? run.head_branch;
    const known = await db.selectDistinct({ intentId: t.githubLinks.intentId }).from(t.githubLinks)
      .where(and(eq(t.githubLinks.projectId, projectId), eq(t.githubLinks.repo, repo), or(eq(t.githubLinks.sha, sha), eq(t.githubLinks.ref, sha))));
    const ids = [...new Set([...known.map((k) => k.intentId), ...idsIn(branch)])];
    const state = run.status === 'completed' ? run.conclusion ?? 'completed' : run.status;
    return ids.map((intentId) => ({
      intentId, repo, kind: 'check' as const, ref: `${event === 'check_run' ? 'run' : 'suite'}-${run.id}`, sha,
      title: run.name ?? run.app?.name ?? 'checagem', url: run.html_url ?? run.url ?? null, state, author: run.app?.slug ?? null, at: run.completed_at ?? run.started_at ?? run.updated_at ?? now,
    }));
  }
  return [];
}

export interface DeliveryResult { status: 'duplicate' | 'ignored' | 'stored'; links: number; reason?: string; projects?: number[] }

/**
 * Records one delivery (once: GitHub retries with the same X-GitHub-Delivery id) and upserts the
 * links it describes, in each given project that lists the repository. A repository no project
 * lists is recorded but not linked.
 */
export async function receiveDelivery(db: Db, { id, event, payload, projects }: { id: string; event: string; payload: any; projects: { id: number; repositories: { github: string }[] }[] }): Promise<DeliveryResult> {
  const repo = payload?.repository?.full_name ?? null;
  return db.transaction(async (tx) => {
    const inserted = await tx.insert(t.githubDeliveries).values({ id, event, repo, payload }).onConflictDoNothing().returning();
    if (!inserted.length) return { status: 'duplicate', links: 0 };
    if (!HANDLED.includes(event) || event === 'ping') return { status: 'ignored', links: 0, reason: event === 'ping' ? 'ping' : `evento ${event} não é usado` };
    const targets = projects.filter((p) => p.repositories.some((r) => r.github.toLowerCase() === String(repo).toLowerCase()));
    if (!targets.length) return { status: 'ignored', links: 0, reason: `repositório ${repo} não está no hub` };
    let count = 0;
    const touched: number[] = [];
    for (const project of targets) {
      const links = await linksFrom(tx as unknown as Db, event, payload, project.id);
      for (const l of links) {
        await tx.insert(t.githubLinks).values({ ...l, projectId: project.id }).onConflictDoUpdate({
          target: [t.githubLinks.projectId, t.githubLinks.kind, t.githubLinks.repo, t.githubLinks.ref, t.githubLinks.intentId],
          set: { sha: l.sha, title: l.title, url: l.url, state: l.state, author: l.author, at: l.at },
        });
      }
      count += links.length;
      if (links.length) touched.push(project.id);
    }
    return { status: 'stored', links: count, ...(touched.length ? { projects: touched } : {}) };
  });
}
