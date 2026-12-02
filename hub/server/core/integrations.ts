// A project's own integrations, set in the interface by whoever administers the project: the
// GitHub token the repository tools read with, and the Anthropic key the project's chat uses.
// Each value is sealed under the server's AIGILE_SECRET_KEY (secrets.ts) and bound to its project
// and name, so a sealed value copied to another project or another field does not open. The
// browser only ever sees a hint of the last characters.
import { and, eq } from 'drizzle-orm';
import type { Db } from './db.ts';
import * as t from './schema.ts';
import { masterKey, seal, unseal } from './secrets.ts';

export const INTEGRATIONS = ['github_token', 'anthropic_api_key'] as const;
export type IntegrationName = (typeof INTEGRATIONS)[number];
export type ProjectIntegrations = Partial<Record<IntegrationName, string>>;

const context = (projectId: number, name: IntegrationName) => `project-secret:${name}:${projectId}`;

export class IntegrationError extends Error {}

/** The value as typed, trimmed, or an error that says what is wrong with it. */
export function checkIntegration(name: IntegrationName, value: unknown): string {
  const v = String(value ?? '').trim();
  if (name === 'anthropic_api_key' && !/^sk-ant-[A-Za-z0-9_-]{20,250}$/.test(v)) throw new IntegrationError('Isso não parece uma chave da API da Anthropic (começa com sk-ant-).');
  if (name === 'github_token' && !/^(gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})$/.test(v)) throw new IntegrationError('Isso não parece um token do GitHub (começa com github_pat_ ou ghp_).');
  return v;
}

export const hintOf = (name: IntegrationName, value: string) => `${name === 'anthropic_api_key' ? 'sk-ant-' : value.startsWith('github_pat_') ? 'github_pat_' : value.slice(0, 4)}…${value.slice(-4)}`;

export async function saveIntegration(db: Db, projectId: number, name: IntegrationName, value: string, by: string, env = process.env) {
  const master = masterKey(env.AIGILE_SECRET_KEY);
  if (!master) throw new IntegrationError('Este hub não guarda chaves: falta AIGILE_SECRET_KEY no servidor.');
  const row = { projectId, name, sealed: seal(value, master, context(projectId, name)), hint: hintOf(name, value), updatedBy: by, updatedAt: new Date().toISOString() };
  await db.insert(t.projectSecrets).values(row).onConflictDoUpdate({ target: [t.projectSecrets.projectId, t.projectSecrets.name], set: { sealed: row.sealed, hint: row.hint, updatedBy: by, updatedAt: row.updatedAt } });
  return row.hint;
}

export async function deleteIntegration(db: Db, projectId: number, name: IntegrationName) {
  await db.delete(t.projectSecrets).where(and(eq(t.projectSecrets.projectId, projectId), eq(t.projectSecrets.name, name)));
}

/** What the project's administrators see: which integrations are set, by whom and a hint. */
export async function integrationHints(db: Db, projectId: number) {
  const rows = await db.select({ name: t.projectSecrets.name, hint: t.projectSecrets.hint, updatedBy: t.projectSecrets.updatedBy, updatedAt: t.projectSecrets.updatedAt }).from(t.projectSecrets).where(eq(t.projectSecrets.projectId, projectId));
  return Object.fromEntries(rows.map((r) => [r.name, { hint: r.hint, updatedBy: r.updatedBy, updatedAt: r.updatedAt }])) as Partial<Record<IntegrationName, { hint: string; updatedBy: string; updatedAt: string }>>;
}

/** The opened values, only on the server and only to call GitHub or the model. */
export async function loadIntegrations(db: Db, projectId: number, env = process.env): Promise<ProjectIntegrations> {
  const master = masterKey(env.AIGILE_SECRET_KEY);
  if (!master) return {};
  const rows = await db.select({ name: t.projectSecrets.name, sealed: t.projectSecrets.sealed }).from(t.projectSecrets).where(eq(t.projectSecrets.projectId, projectId));
  const out: ProjectIntegrations = {};
  for (const r of rows) {
    if (!(INTEGRATIONS as readonly string[]).includes(r.name)) continue;
    const name = r.name as IntegrationName;
    const value = unseal(r.sealed, master, context(projectId, name));
    if (value) out[name] = value;
  }
  return out;
}
