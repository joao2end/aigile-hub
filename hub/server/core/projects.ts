// Projects of the hub. Each one has its own queue, intents, harness, records, people and
// repositories; an account takes part in a project through a membership (auth.ts). Projects are
// registered in the interface by whoever administers the hub.
import { randomBytes } from 'node:crypto';
import { asc, eq, isNull } from 'drizzle-orm';
import { validateConfig } from 'aigile-kit/hub/lib/config.mjs';
import { slug as slugOf } from 'aigile-kit/hub/lib/store.mjs';
import { AuthError, type Project } from './auth.ts';
import type { Db } from './db.ts';
import * as t from './schema.ts';

export const newWebhookSecret = () => randomBytes(32).toString('hex');

/** Accepts "owner/name" lines or { id, github, branch } objects; the id defaults to the repository's name. */
export function checkRepositories(input: unknown): t.Repository[] {
  const list = (Array.isArray(input) ? input : []).map((r) => (typeof r === 'string' ? { github: r } : r))
    .map((r: any) => ({ github: String(r?.github ?? '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$|\/$/g, ''), id: String(r?.id ?? '').trim(), branch: String(r?.branch ?? '').trim() }))
    .filter((r) => r.github)
    .map((r) => ({ id: r.id || r.github.split('/')[1] || r.github, github: r.github, ...(r.branch ? { branch: r.branch } : {}) }));
  try {
    validateConfig({ repositories: list, people: [] });
  } catch (err) {
    throw new AuthError(400, (err as Error).message.replace(/^hub\.config\.json inválido:\n- /, '').replace(/\n- /g, ' '));
  }
  return list;
}

function checkProjectName(name: unknown) {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length < 2 || clean.length > 80) throw new AuthError(400, 'Dê um nome ao projeto (de 2 a 80 caracteres).');
  return clean;
}

export async function projectBySlug(db: Db, slug: string | undefined) {
  if (!slug) return undefined;
  const [p] = await db.select().from(t.projects).where(eq(t.projects.slug, slug)).limit(1);
  return p?.archivedAt ? undefined : p;
}

export const listProjects = (db: Db) => db.select().from(t.projects).where(isNull(t.projects.archivedAt)).orderBy(asc(t.projects.name));

export async function firstProject(db: Db) {
  const [p] = await db.select().from(t.projects).where(isNull(t.projects.archivedAt)).orderBy(asc(t.projects.id)).limit(1);
  return p;
}

/** A new project. `harness` is its first harness text (the kit's template, in the hub). */
export async function createProject(db: Db, p: { name: string; slug?: string; repositories?: unknown; createdBy?: string; harness?: string; at?: Date }): Promise<Project> {
  const name = checkProjectName(p.name);
  const base = slugOf(p.slug || name).slice(0, 40) || 'projeto';
  const taken = new Set((await db.select({ slug: t.projects.slug }).from(t.projects)).map((r) => r.slug));
  if (p.slug && taken.has(base)) throw new AuthError(409, `Já existe um projeto com o endereço "${base}".`);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  const [row] = await db.insert(t.projects).values({ slug, name, repositories: checkRepositories(p.repositories), webhookSecret: newWebhookSecret(), createdBy: p.createdBy ?? null }).returning();
  if (p.harness?.trim()) await db.insert(t.harnessVersions).values({ projectId: row!.id, text: p.harness, savedBy: p.createdBy ?? null, via: 'system', at: (p.at ?? new Date()).toISOString() });
  return row!;
}

export async function updateProject(db: Db, id: number, p: { name?: unknown; repositories?: unknown; archived?: boolean; rotateWebhookSecret?: boolean }) {
  const set: Partial<typeof t.projects.$inferInsert> = {};
  if (p.name !== undefined) set.name = checkProjectName(p.name);
  if (p.repositories !== undefined) set.repositories = checkRepositories(p.repositories);
  if (p.archived !== undefined) set.archivedAt = p.archived ? new Date().toISOString() : null;
  if (p.rotateWebhookSecret) set.webhookSecret = newWebhookSecret();
  if (!Object.keys(set).length) throw new AuthError(400, 'Nada para alterar.');
  const [row] = await db.update(t.projects).set(set).where(eq(t.projects.id, id)).returning();
  return row!;
}
